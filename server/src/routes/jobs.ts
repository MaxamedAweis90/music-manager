import { Router } from 'express';
import type { Logger } from 'pino';
import { z } from 'zod';
import { AppError } from '../errors/AppError.js';
import { validate } from '../middleware/validate.js';
import { JobModel, JOB_STATUSES, type JobDoc } from '../models/Job.js';
import type { AuthService } from '../services/auth/authService.js';
import { isTerminalJobStatus } from '../services/jobs/jobQueue.js';
import { getJob, listJobs } from '../services/jobs/jobService.js';
import {
  serializeJobEvent,
  type JobEvent,
  type JobEventHub,
  type JobEventType,
} from '../services/jobs/sseHub.js';

const objectIdSchema = z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid id');

const jobIdParamsSchema = z.object({ id: objectIdSchema });

const listQuerySchema = z.strictObject({
  status: z.enum(JOB_STATUSES).optional(),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

type JobIdParams = z.infer<typeof jobIdParamsSchema>;
type ListQuery = z.infer<typeof listQuerySchema>;

export interface JobsRouterDeps {
  hub: JobEventHub;
  heartbeatMs: number;
  sessionCheckMs?: number;
  authService?: AuthService;
  logger?: Logger;
}

function jobToEvent(job: JobDoc): JobEvent {
  let type: JobEventType;
  if (job.status === 'completed') type = 'completed';
  else if (job.status === 'failed' || job.status === 'cancelled') type = 'failed';
  else if (job.status === 'queued') type = 'queued';
  else type = job.stage === 'transcoding' ? 'transcoding' : 'downloading';

  const stage = job.stage ?? (job.status === 'queued' ? 'queued' : type);
  return {
    type,
    jobId: job._id.toString(),
    stage,
    progress: job.progress ?? (type === 'completed' ? 100 : 0),
    ...(job.message ? { message: job.message } : {}),
    ...(job.trackId ? { trackId: job.trackId.toString() } : {}),
    ...(job.error ? { error: { code: job.error.code, message: job.error.message } } : {}),
  };
}

export function createJobsRouter(deps: JobsRouterDeps): Router {
  const { hub, heartbeatMs, sessionCheckMs, authService, logger } = deps;
  const router = Router();

  router.get('/', validate({ query: listQuerySchema }), async (req, res) => {
    const query = req.validated!.query as ListQuery;
    const items = await listJobs({
      limit: query.limit,
      ...(query.status !== undefined ? { status: query.status } : {}),
    });
    res.status(200).json({ items });
  });

  router.get('/:id/events', validate({ params: jobIdParamsSchema }), async (req, res) => {
    const { id } = req.validated!.params as JobIdParams;
    const initial = await JobModel.findById(id).exec();
    if (!initial) throw new AppError(404, 'JOB_NOT_FOUND', 'Job not found');

    res.status(200);
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders();

    let ended = false;
    let phase: 'buffering' | 'live' = 'buffering';
    let unsubscribe: (() => void) | null = null;
    let heartbeat: NodeJS.Timeout | null = null;
    let sessionCheck: NodeJS.Timeout | null = null;
    let sessionCheckInFlight = false;
    let lastWrittenKey = '';
    const buffered: JobEvent[] = [];

    const cleanup = (): void => {
      if (heartbeat) {
        clearInterval(heartbeat);
        heartbeat = null;
      }
      if (sessionCheck) {
        clearInterval(sessionCheck);
        sessionCheck = null;
      }
      if (unsubscribe) {
        unsubscribe();
        unsubscribe = null;
      }
    };

    const endStream = (): void => {
      if (ended) return;
      ended = true;
      cleanup();
      if (!res.writableEnded) res.end();
    };

    const writeEvent = (event: JobEvent): void => {
      if (ended) return;
      const key = `${event.type}|${event.stage}|${event.progress}|${event.trackId ?? ''}|${event.error?.code ?? ''}|${event.message ?? ''}`;
      if (key === lastWrittenKey) return;
      lastWrittenKey = key;
      res.write(`event: ${event.type}\ndata: ${JSON.stringify(serializeJobEvent(event))}\n\n`);
      if (event.type === 'completed' || event.type === 'failed') endStream();
    };

    const onClose = (): void => {
      ended = true;
      cleanup();
    };
    res.on('close', onClose);

    heartbeat = setInterval(() => {
      if (!ended && !res.writableEnded) res.write(': heartbeat\n\n');
    }, heartbeatMs);
    heartbeat.unref();

    const auth = req.auth;
    if (authService && auth) {
      const sessionId = auth.session._id;
      const intervalMs = sessionCheckMs ?? 30_000;
      sessionCheck = setInterval(() => {
        if (ended || sessionCheckInFlight) return;
        sessionCheckInFlight = true;
        void authService
          .isSessionActive(sessionId)
          .then((active) => {
            if (!active) endStream();
          })
          .catch((error: unknown) => {
            logger?.warn({ err: error, jobId: id }, 'Failed to revalidate SSE session');
            endStream();
          })
          .finally(() => {
            sessionCheckInFlight = false;
          });
      }, intervalMs);
      sessionCheck.unref();
    }

    unsubscribe = hub.subscribe(id, (event) => {
      if (phase === 'buffering') buffered.push(event);
      else writeEvent(event);
    });

    try {
      const fresh = await JobModel.findById(id).exec();
      if (!fresh) {
        writeEvent({
          type: 'failed',
          jobId: id,
          stage: 'failed',
          progress: 0,
          error: { code: 'JOB_NOT_FOUND', message: 'Job not found' },
        });
        return;
      }

      for (const event of buffered) writeEvent(event);
      if (!ended) writeEvent(jobToEvent(fresh));
      if (ended || isTerminalJobStatus(fresh.status)) {
        endStream();
        return;
      }
      phase = 'live';
    } catch (error) {
      logger?.error({ err: error, jobId: id }, 'Failed to stream job events');
      endStream();
    }
  });

  router.get('/:id', validate({ params: jobIdParamsSchema }), async (req, res) => {
    const { id } = req.validated!.params as JobIdParams;
    const job = await getJob(id);
    res.status(200).json({ job });
  });

  return router;
}
