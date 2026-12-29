import type { JobError, JobStatus, JobType } from '../../models/Job.js';
import type { JobDoc } from '../../models/Job.js';

export interface JobDTO {
  id: string;
  type: JobType;
  status: JobStatus;
  stage: string | null;
  progress: number | null;
  message: string | null;
  trackId: string | null;
  result: Record<string, unknown> | null;
  error: JobError | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
}

/**
 * Explicit public representation of a job. The stored payload and internal
 * fields stay server-side.
 */
export function toJobDTO(job: JobDoc): JobDTO {
  return {
    id: job._id.toString(),
    type: job.type,
    status: job.status,
    stage: job.stage,
    progress: job.progress,
    message: job.message,
    trackId: job.trackId ? job.trackId.toString() : null,
    result: job.result ?? null,
    error: job.error ? { code: job.error.code, message: job.error.message } : null,
    createdAt: job.createdAt.toISOString(),
    startedAt: job.startedAt ? job.startedAt.toISOString() : null,
    finishedAt: job.finishedAt ? job.finishedAt.toISOString() : null,
  };
}
