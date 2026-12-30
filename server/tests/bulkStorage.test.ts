import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import mongoose, { Types } from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { JobModel, type JobDoc } from '../src/models/Job.js';
import { TrackModel, type TrackDoc } from '../src/models/Track.js';
import { authenticateTestAgent } from './helpers/authAgent.js';
import { createTrackFixture } from './helpers/trackFixtures.js';
import { createTestContext, type TestContext } from './helpers/testContext.js';

const PASSWORD = 'correct-horse-battery-staple';
const AUDIO = Buffer.from(
  Array.from({ length: 600 }, (_, index) => (index * 13) % 251),
);

let ctx: TestContext;
let agent: ReturnType<typeof request.agent>;

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitFor<T>(
  check: () => Promise<T | null | undefined | false>,
  timeoutMs = 8000,
  intervalMs = 20,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = await check();
    if (value) return value;
    await delay(intervalMs);
  }
  throw new Error('Timed out waiting for condition');
}

function sha256(bytes: Buffer): string {
  return crypto.createHash('sha256').update(bytes).digest('hex');
}

async function clearDir(dir: string): Promise<void> {
  await fs.mkdir(dir, { recursive: true });
  const entries = await fs.readdir(dir);
  await Promise.all(
    entries
      .filter((entry) => !entry.startsWith('.'))
      .map((entry) => fs.rm(path.join(dir, entry), { recursive: true, force: true })),
  );
}

async function clearGridfs(): Promise<void> {
  const db = mongoose.connection.db;
  if (!db) throw new Error('No database connection');
  for (const name of ['audio.files', 'audio.chunks', 'covers.files', 'covers.chunks']) {
    await db.collection(name).deleteMany({});
  }
}

async function createLocalTrack(options: { writeFile?: boolean } = {}): Promise<TrackDoc> {
  const id = new Types.ObjectId();
  const localFile = `${id.toString()}.mp3`;
  if (options.writeFile !== false) {
    await fs.writeFile(path.join(ctx.config.storageDir, 'tracks', localFile), AUDIO);
  }
  return createTrackFixture({
    _id: id,
    localFile,
    localCoverFile: null,
    sizeBytes: AUDIO.length,
    sha256: sha256(AUDIO),
    format: 'mp3',
    storageState: 'local_only',
  });
}

async function startBulk(
  body: Record<string, unknown>,
): Promise<request.Response> {
  return agent.post('/api/v1/storage/bulk').send(body);
}

async function waitForJob(jobId: string): Promise<JobDoc> {
  return waitFor(async () => {
    const job = await JobModel.findById(jobId).exec();
    return job && job.status !== 'queued' && job.status !== 'running' ? job : null;
  });
}

async function runBulk(body: Record<string, unknown>): Promise<JobDoc> {
  const res = await startBulk(body);
  expect(res.status, JSON.stringify(res.body)).toBe(202);
  expect(Object.keys(res.body)).toEqual(['jobId']);
  return waitForJob(res.body.jobId as string);
}

async function getTrackState(trackId: Types.ObjectId | string): Promise<TrackDoc['storageState']> {
  const doc = await TrackModel.findById(trackId).select({ storageState: 1 }).lean().exec();
  if (!doc) throw new Error('Track not found');
  return doc.storageState;
}

beforeAll(async () => {
  ctx = await createTestContext({ STARTER_PASSWORD: PASSWORD });
  const auth = await authenticateTestAgent(ctx);
  agent = auth.agent;
});

afterAll(async () => {
  await ctx.close();
});

beforeEach(async () => {
  await Promise.all([TrackModel.deleteMany({}), JobModel.deleteMany({})]);
  await clearGridfs();
  for (const subdir of ['tracks', 'covers', 'tmp']) {
    await clearDir(path.join(ctx.config.storageDir, subdir));
  }
});

describe('bulk storage operations', () => {
  it('requires authentication and validates action and track ids', async () => {
    const anonymous = await request(ctx.app)
      .post('/api/v1/storage/bulk')
      .send({ action: 'push' });
    expect(anonymous.status).toBe(401);

    const id = new Types.ObjectId().toString();
    const invalidBodies = [
      {},
      { action: 'copy' },
      { action: 'push', trackIds: [] },
      { action: 'push', trackIds: ['not-an-id'] },
      { action: 'push', trackIds: [id, id] },
      { action: 'push', unexpected: true },
    ];
    for (const body of invalidBodies) {
      const res = await startBulk(body);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    }

    const unknown = await startBulk({
      action: 'push',
      trackIds: [new Types.ObjectId().toString()],
    });
    expect(unknown.status).toBe(400);
    expect(unknown.body.error.code).toBe('UNKNOWN_TRACK_IDS');
  });

  it('rejects bulk selections over the 500-track guard', async () => {
    const trackIds = Array.from({ length: 501 }, () => new Types.ObjectId().toString());
    const res = await startBulk({ action: 'push', trackIds });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('BULK_LIMIT_EXCEEDED');
    expect(res.body.error.details).toMatchObject({ max: 500, received: 501 });
  });

  it('runs bulk push, offload, and pull jobs with progress and state changes', async () => {
    const a = await createLocalTrack();
    const b = await createLocalTrack();
    const c = await createLocalTrack();

    const pushSelected = await runBulk({
      action: 'push',
      trackIds: [a._id.toString(), b._id.toString()],
    });
    expect(pushSelected.type).toBe('bulk_sync');
    expect(pushSelected.status).toBe('completed');
    expect(pushSelected.error).toBeNull();
    expect(pushSelected.result).toMatchObject({
      action: 'push',
      total: 2,
      succeeded: 2,
      failed: 0,
      skipped: 0,
    });
    expect(
      (pushSelected.result as { entries: Array<{ trackId: string; status: string }> }).entries,
    ).toEqual([
      expect.objectContaining({ trackId: a._id.toString(), status: 'succeeded' }),
      expect.objectContaining({ trackId: b._id.toString(), status: 'succeeded' }),
    ]);
    expect(await getTrackState(a._id)).toBe('synced');
    expect(await getTrackState(b._id)).toBe('synced');
    expect(await getTrackState(c._id)).toBe('local_only');

    const pushAll = await runBulk({ action: 'push' });
    expect(pushAll.status).toBe('completed');
    expect(pushAll.result).toMatchObject({
      action: 'push',
      total: 1,
      succeeded: 1,
      failed: 0,
      skipped: 2,
    });
    expect(await getTrackState(c._id)).toBe('synced');

    const offloadA = await runBulk({
      action: 'offload',
      trackIds: [a._id.toString()],
    });
    expect(offloadA.status).toBe('completed');
    expect(offloadA.result).toMatchObject({ action: 'offload', total: 1, succeeded: 1 });
    expect(await getTrackState(a._id)).toBe('db_only');
    await expect(
      fs.access(path.join(ctx.config.storageDir, 'tracks', a.localFile!)),
    ).rejects.toThrow();

    const pullA = await runBulk({ action: 'pull', trackIds: [a._id.toString()] });
    expect(pullA.status).toBe('completed');
    expect(await getTrackState(a._id)).toBe('synced');
    expect(
      await fs.readFile(path.join(ctx.config.storageDir, 'tracks', a.localFile!)),
    ).toEqual(AUDIO);

    const noop = await startBulk({
      action: 'push',
      trackIds: [a._id.toString()],
    });
    expect(noop.status).toBe(409);
    expect(noop.body.error.code).toBe('NO_ELIGIBLE_TRACKS');
  });

  it('continues after a failing entry and reports per-track failures', async () => {
    const good = await createLocalTrack();
    const broken = await createLocalTrack({ writeFile: false });
    const job = await runBulk({
      action: 'push',
      trackIds: [good._id.toString(), broken._id.toString()],
    });
    expect(job.status).toBe('completed');
    expect(job.result).toMatchObject({
      action: 'push',
      total: 2,
      succeeded: 1,
      failed: 1,
    });
    const entries = (job.result as {
      entries: Array<{ trackId: string; status: string; error?: { code: string } }>;
    }).entries;
    expect(entries[0]).toMatchObject({ trackId: good._id.toString(), status: 'succeeded' });
    expect(entries[1]).toMatchObject({
      trackId: broken._id.toString(),
      status: 'failed',
      error: expect.objectContaining({ code: expect.any(String) }),
    });
    expect(await getTrackState(good._id)).toBe('synced');
  });
});
