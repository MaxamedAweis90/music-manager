import type { QueryFilter } from 'mongoose';
import { AppError } from '../../errors/AppError.js';
import { JobModel, type JobDoc, type JobStatus } from '../../models/Job.js';
import { toJobDTO, type JobDTO } from './jobDto.js';

const JOB_NOT_FOUND_MESSAGE = 'Job not found';
const MAX_LIST_LIMIT = 100;

export interface ListJobsInput {
  status?: JobStatus;
  limit: number;
}

export async function getJob(id: string): Promise<JobDTO> {
  const job = await JobModel.findById(id).exec();
  if (!job) throw new AppError(404, 'JOB_NOT_FOUND', JOB_NOT_FOUND_MESSAGE);
  return toJobDTO(job);
}

export async function listJobs(input: ListJobsInput): Promise<JobDTO[]> {
  const limit = Math.min(Math.max(input.limit, 1), MAX_LIST_LIMIT);
  const filter: QueryFilter<JobDoc> = {};
  if (input.status) filter.status = input.status;
  const jobs = await JobModel.find(filter)
    .sort({ createdAt: -1, _id: -1 })
    .limit(limit)
    .exec();
  return jobs.map(toJobDTO);
}
