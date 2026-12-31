import fs from 'node:fs/promises';
import path from 'node:path';
import { Types } from 'mongoose';
import type { Logger } from 'pino';
import { AppError } from '../../errors/AppError.js';
import { JobModel, type JobError, type JobStatus, type JobType } from '../../models/Job.js';
import { ensureStorageDirs } from '../../utils/filesystem.js';
import {
  createAbortError,
  isAbortError,
} from '../media/process.js';
import type { JobEventHub, JobEventType } from './sseHub.js';

export type ReportableJobStage =
  | 'downloading'
  | 'transcoding'
  | 'listing'
  | 'importing'
  | 'processing'
  | 'scanning'
  | 'applying';

export interface InlineJobResult {
  jobId: string;
  status: JobStatus;
  trackId: string | null;
  result: Record<string, unknown> | null;
  error: JobError | null;
}

export interface JobHandlerContext {
  jobId: string;
  payload: Record<string, unknown>;
  signal: AbortSignal;
  report: (
    stage: ReportableJobStage,
    progress: number,
    message?: string | null,
  ) => Promise<void>;
  /**
   * Runs a child job immediately on the current queue slot (sequentially,
   * without waiting behind the parent) and resolves with its terminal state.
   */
  runChild: (
    type: JobType,
    payload: Record<string, unknown>,
  ) => Promise<InlineJobResult>;
}

export interface JobHandlerResult {
  trackId?: string;
  result?: Record<string, unknown>;
}

export type JobHandler = (context: JobHandlerContext) => Promise<JobHandlerResult>;

export const IMPORT_DOWNLOAD_CONCURRENCY = 3;

export interface JobQueueDeps {
  concurrency: number;
  /** Optional per-type concurrency override (others use `concurrency`). */
  typeConcurrency?: Partial<Record<JobType, number>>;
  timeoutMs: number;
  storageDir: string;
  logger: Logger;
  hub: JobEventHub;
  handlers: Partial<Record<JobType, JobHandler>>;
}

interface ActiveJob {
  type: JobType;
  controller: AbortController;
  timeout: NodeJS.Timeout | null;
  timedOut: boolean;
  cancelled: boolean;
  promise: Promise<void>;
}

interface PendingJob {
  jobId: string;
  type: JobType;
}

function toJobError(error: unknown): JobError {
  if (error instanceof AppError) {
    return { code: error.code, message: error.message };
  }
  if (isAbortError(error)) {
    return { code: 'JOB_ABORTED', message: 'Job aborted' };
  }
  return { code: 'INTERNAL_ERROR', message: 'Internal server error' };
}

export class JobQueue {
  readonly ready: Promise<void>;

  private readonly concurrency: number;
  private readonly totalConcurrency: number;
  private readonly typeConcurrency: Partial<Record<JobType, number>>;
  private readonly timeoutMs: number;
  private readonly storageDir: string;
  private readonly logger: Logger;
  private readonly hub: JobEventHub;
  private readonly handlers: Partial<Record<JobType, JobHandler>>;

  private readonly pending: PendingJob[] = [];
  private readonly active = new Map<string, ActiveJob>();
  private stopped = false;
  private stopPromise: Promise<void> | null = null;

  constructor(deps: JobQueueDeps) {
    this.concurrency = deps.concurrency;
    this.typeConcurrency = { ...(deps.typeConcurrency ?? {}) };
    const overrideLimits = Object.values(this.typeConcurrency).filter(
      (value): value is number => typeof value === 'number' && value > 0,
    );
    this.totalConcurrency = Math.max(this.concurrency, ...overrideLimits);
    this.timeoutMs = deps.timeoutMs;
    this.storageDir = deps.storageDir;
    this.logger = deps.logger;
    this.hub = deps.hub;
    this.handlers = deps.handlers;
    this.ready = this.initialize();
  }

  private async initialize(): Promise<void> {
    await ensureStorageDirs(this.storageDir);
    await this.cleanupTmp();
    await this.recoverStaleJobs();
    if (this.stopped) return;

    const queued = await JobModel.find({ status: 'queued' })
      .sort({ createdAt: 1, _id: 1 })
      .exec();
    for (const job of queued) {
      this.pending.push({ jobId: job._id.toString(), type: job.type });
    }
    this.schedule();
  }

  private async cleanupTmp(): Promise<void> {
    const tmpDir = path.join(this.storageDir, 'tmp');
    await fs.mkdir(tmpDir, { recursive: true });
    const entries = await fs.readdir(tmpDir, { withFileTypes: true });
    await Promise.all(
      entries
        .filter((entry) => !entry.name.startsWith('.'))
        .map((entry) => fs.rm(path.join(tmpDir, entry.name), { recursive: true, force: true })),
    );
  }

  private async recoverStaleJobs(): Promise<void> {
    const now = new Date();
    await JobModel.updateMany(
      { status: 'running' },
      {
        $set: {
          status: 'failed',
          stage: 'failed',
          message: null,
          error: { code: 'JOB_INTERRUPTED', message: 'Job interrupted by server restart' },
          finishedAt: now,
        },
      },
    ).exec();
  }

  async enqueue(type: JobType, payload: Record<string, unknown>): Promise<{ jobId: string }> {
    await this.ready;
    if (this.stopped) {
      throw new AppError(503, 'QUEUE_STOPPED', 'Job queue is not available');
    }

    const job = await JobModel.create({
      type,
      status: 'queued',
      stage: 'queued',
      progress: 0,
      message: null,
      payload,
    });
    const jobId = job._id.toString();
    this.hub.publish({ type: 'queued', jobId, stage: 'queued', progress: 0 });
    this.pending.push({ jobId, type });
    this.schedule();
    return { jobId };
  }

  private activeCountOfType(type: JobType): number {
    let count = 0;
    for (const active of this.active.values()) {
      if (active.type === type) count += 1;
    }
    return count;
  }

  private startJob(jobId: string, type: JobType): void {
    const controller = new AbortController();
    const entry: ActiveJob = {
      type,
      controller,
      timeout: null,
      timedOut: false,
      cancelled: false,
      promise: Promise.resolve(),
    };
    const rawPromise = this.runJob(jobId, entry);
    entry.promise = rawPromise
      .catch((error: unknown) => {
        this.logger.error({ err: error, jobId }, 'Job runner failed unexpectedly');
      })
      .finally(() => {
        this.active.delete(jobId);
        this.schedule();
      });
    this.active.set(jobId, entry);
  }

  private schedule(): void {
    if (this.stopped) return;
    let startedAny = true;
    while (startedAny) {
      startedAny = false;
      if (this.active.size >= this.totalConcurrency) return;
      for (let index = 0; index < this.pending.length; index += 1) {
        const item = this.pending[index]!;
        const typeLimit = this.typeConcurrency[item.type] ?? this.concurrency;
        if (this.activeCountOfType(item.type) >= typeLimit) continue;
        this.pending.splice(index, 1);
        this.startJob(item.jobId, item.type);
        startedAny = true;
        break;
      }
    }
  }

  private publishFailed(
    jobId: string,
    stage: string,
    progress: number,
    error: JobError,
  ): void {
    this.hub.publish({
      type: 'failed',
      jobId,
      stage,
      progress,
      error,
    });
  }

  private async runJob(jobId: string, entry: ActiveJob): Promise<void> {
    const startedJob = await JobModel.findOneAndUpdate(
      { _id: jobId, status: 'queued' },
      { $set: { status: 'running', startedAt: new Date() } },
      { returnDocument: 'after' },
    ).exec();
    if (!startedJob) return;

    const handler = this.handlers[startedJob.type];
    if (!handler) {
      const error: JobError = {
        code: 'UNSUPPORTED_JOB_TYPE',
        message: `Unsupported job type: ${startedJob.type}`,
      };
      await JobModel.updateOne(
        { _id: jobId },
        {
          $set: {
            status: 'failed',
            stage: 'failed',
            message: null,
            error,
            finishedAt: new Date(),
          },
        },
      ).exec();
      this.publishFailed(jobId, 'failed', startedJob.progress ?? 0, error);
      return;
    }

    let lastStage: string = startedJob.stage ?? 'queued';
    let lastProgress = startedJob.progress ?? 0;
    let lastMessage: string | null = startedJob.message;

    const report: JobHandlerContext['report'] = async (stage, progress, message = null) => {
      if (entry.controller.signal.aborted) return;
      const rounded = Math.max(0, Math.min(100, Math.round(progress)));
      const normalizedMessage = message ? message : null;
      if (
        stage === lastStage &&
        rounded === lastProgress &&
        normalizedMessage === lastMessage
      ) {
        return;
      }
      lastStage = stage;
      lastProgress = rounded;
      lastMessage = normalizedMessage;
      await JobModel.updateOne(
        { _id: jobId, status: 'running' },
        { $set: { stage, progress: rounded, message: normalizedMessage } },
      ).exec();
      const eventType: JobEventType = stage === 'transcoding' ? 'transcoding' : 'downloading';
      this.hub.publish({
        type: eventType,
        jobId,
        stage,
        progress: rounded,
        ...(normalizedMessage ? { message: normalizedMessage } : {}),
      });
    };

    entry.timeout = setTimeout(() => {
      entry.timedOut = true;
      entry.controller.abort();
    }, this.timeoutMs);

    const runChild: JobHandlerContext['runChild'] = async (childType, childPayload) => {
      if (this.stopped) {
        throw new AppError(503, 'QUEUE_STOPPED', 'Job queue is not available');
      }
      if (entry.controller.signal.aborted) throw createAbortError();

      const child = await JobModel.create({
        type: childType,
        status: 'queued',
        stage: 'queued',
        progress: 0,
        payload: childPayload,
      });
      const childId = child._id.toString();
      this.hub.publish({ type: 'queued', jobId: childId, stage: 'queued', progress: 0 });

      const childController = new AbortController();
      const onParentAbort = (): void => childController.abort();
      entry.controller.signal.addEventListener('abort', onParentAbort, { once: true });
      const childEntry: ActiveJob = {
        type: childType,
        controller: childController,
        timeout: null,
        timedOut: false,
        cancelled: false,
        promise: Promise.resolve(),
      };
      // Register the inline child so shutdown/abort reaches it and no extra
      // slot is used beyond the parent's slot.
      const childPromise = this.runJob(childId, childEntry).catch(
        (error: unknown) => {
          this.logger.error({ err: error, jobId: childId }, 'Child job runner failed unexpectedly');
        },
      );
      childEntry.promise = childPromise;
      this.active.set(childId, childEntry);
      try {
        await childPromise;
      } finally {
        entry.controller.signal.removeEventListener('abort', onParentAbort);
        this.active.delete(childId);
      }

      const finished = await JobModel.findById(childId).exec();
      if (!finished) {
        throw new AppError(500, 'JOB_NOT_FOUND', 'Child job disappeared');
      }
      return {
        jobId: childId,
        status: finished.status,
        trackId: finished.trackId ? finished.trackId.toString() : null,
        result: finished.result ?? null,
        error: finished.error
          ? { code: finished.error.code, message: finished.error.message }
          : null,
      };
    };

    try {
      const result = await handler({
        jobId,
        payload: startedJob.payload,
        signal: entry.controller.signal,
        report,
        runChild,
      });

      if (entry.timedOut) throw createAbortError('Job timed out');
      if (entry.cancelled) throw createAbortError('Job cancelled');

      const trackId = result.trackId ? new Types.ObjectId(result.trackId) : null;
      await JobModel.updateOne(
        { _id: jobId },
        {
          $set: {
            status: 'completed',
            stage: 'completed',
            progress: 100,
            message: null,
            trackId,
            result: result.result ?? null,
            error: null,
            finishedAt: new Date(),
          },
        },
      ).exec();
      this.hub.publish({
        type: 'completed',
        jobId,
        stage: 'completed',
        progress: 100,
        ...(trackId ? { trackId: trackId.toString() } : {}),
      });
    } catch (error) {
      let status: JobStatus = 'failed';
      let stage = 'failed';
      let jobError: JobError;

      if (entry.timedOut) {
        jobError = {
          code: 'JOB_TIMEOUT',
          message: `Job timed out after ${this.timeoutMs}ms`,
        };
        this.logger.warn({ jobId }, 'Job timed out');
      } else if (entry.cancelled) {
        status = 'cancelled';
        stage = 'cancelled';
        jobError = { code: 'JOB_CANCELLED', message: 'Job cancelled' };
        this.logger.info({ jobId }, 'Job cancelled');
      } else {
        jobError = toJobError(error);
        if (error instanceof AppError || isAbortError(error)) {
          this.logger.warn(
            { jobId, code: jobError.code, message: jobError.message },
            'Job failed',
          );
        } else {
          this.logger.error({ err: error, jobId }, 'Job failed unexpectedly');
        }
      }

      await JobModel.updateOne(
        { _id: jobId },
        {
          $set: {
            status,
            stage,
            message: null,
            error: jobError,
            finishedAt: new Date(),
          },
        },
      ).exec();
      this.publishFailed(jobId, stage, lastProgress, jobError);
    } finally {
      if (entry.timeout) clearTimeout(entry.timeout);
    }
  }

  async cancel(jobId: string): Promise<boolean> {
    await this.ready;

    const cancelledQueued = await JobModel.findOneAndUpdate(
      { _id: jobId, status: 'queued' },
      {
        $set: {
          status: 'cancelled',
          stage: 'cancelled',
          message: null,
          error: { code: 'JOB_CANCELLED', message: 'Job cancelled' },
          finishedAt: new Date(),
        },
      },
      { returnDocument: 'after' },
    ).exec();

    if (cancelledQueued) {
      const index = this.pending.findIndex((item) => item.jobId === jobId);
      if (index >= 0) this.pending.splice(index, 1);
      this.publishFailed(
        jobId,
        'cancelled',
        cancelledQueued.progress ?? 0,
        cancelledQueued.error ?? { code: 'JOB_CANCELLED', message: 'Job cancelled' },
      );
      return true;
    }

    const active = this.active.get(jobId);
    if (!active) return false;
    active.cancelled = true;
    active.controller.abort();
    await active.promise;
    return true;
  }

  async stop(): Promise<void> {
    if (this.stopPromise) return this.stopPromise;
    this.stopped = true;
    this.pending.length = 0;

    this.stopPromise = (async () => {
      try {
        await this.ready;
      } catch {
        // Shutting down anyway; active work below is still aborted.
      }
      const activeJobs = [...this.active.values()];
      for (const active of activeJobs) {
        active.cancelled = true;
        active.controller.abort();
      }
      await Promise.allSettled(activeJobs.map((active) => active.promise));
    })();
    return this.stopPromise;
  }
}

export function isTerminalJobStatus(status: JobStatus): boolean {
  return status === 'completed' || status === 'failed' || status === 'cancelled';
}
