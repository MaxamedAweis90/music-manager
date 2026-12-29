import mongoose, { type Model, type Types } from 'mongoose';

export const JOB_TYPES = [
  'import_url',
  'import_playlist',
  'push_to_db',
  'pull_to_local',
  'offload_local',
  'bulk_sync',
  'reconcile',
] as const;
export type JobType = (typeof JOB_TYPES)[number];

export const JOB_STATUSES = ['queued', 'running', 'completed', 'failed', 'cancelled'] as const;
export type JobStatus = (typeof JOB_STATUSES)[number];

export interface JobError {
  code: string;
  message: string;
}

export interface JobDoc {
  _id: Types.ObjectId;
  type: JobType;
  status: JobStatus;
  stage: string | null;
  progress: number | null;
  message: string | null;
  trackId: Types.ObjectId | null;
  payload: Record<string, unknown>;
  result: Record<string, unknown> | null;
  error: JobError | null;
  createdAt: Date;
  updatedAt: Date;
  startedAt: Date | null;
  finishedAt: Date | null;
}

const jobErrorSchema = new mongoose.Schema<JobError>(
  {
    code: { type: String, required: true },
    message: { type: String, required: true },
  },
  { _id: false },
);

const jobSchema = new mongoose.Schema<JobDoc>(
  {
    type: { type: String, enum: JOB_TYPES, required: true },
    status: { type: String, enum: JOB_STATUSES, required: true, default: 'queued' },
    stage: { type: String, default: 'queued' },
    progress: { type: Number, default: 0, min: 0, max: 100 },
    message: { type: String, default: null },
    trackId: { type: mongoose.Schema.Types.ObjectId, ref: 'Track', default: null },
    payload: { type: mongoose.Schema.Types.Mixed, required: true },
    result: { type: mongoose.Schema.Types.Mixed, default: null },
    error: { type: jobErrorSchema, default: null },
    startedAt: { type: Date, default: null },
    finishedAt: { type: Date, default: null },
  },
  { timestamps: true, collection: 'jobs' },
);

jobSchema.index({ status: 1, createdAt: -1, _id: -1 });
jobSchema.index({ trackId: 1 });
jobSchema.index({ type: 1, createdAt: -1 });

export const JobModel: Model<JobDoc> =
  (mongoose.models.Job as Model<JobDoc> | undefined) ??
  mongoose.model<JobDoc>('Job', jobSchema);
