import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import mongoose, { Types } from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { JobModel, type JobDoc } from '../src/models/Job.js';
import { TrackModel, type TrackDoc } from '../src/models/Track.js';
import {
  deleteGridFSFile,
  getGridFSFileInfo,
  uploadFileToGridFS,
} from '../src/services/storage/gridfs.js';
import { authenticateTestAgent } from './helpers/authAgent.js';
import { createTrackFixture } from './helpers/trackFixtures.js';
import { createTestContext, type TestContext } from './helpers/testContext.js';

const PASSWORD = 'correct-horse-battery-staple';
const AUDIO = Buffer.from('phase-eleven-audio-bytes');
const COVER = Buffer.from('phase-eleven-cover-bytes');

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

function sha256(bytes: Buffer): string {
  return crypto.createHash('sha256').update(bytes).digest('hex');
}

async function createTrackWithFiles(): Promise<{ track: TrackDoc; audioPath: string; coverPath: string }> {
  const id = new Types.ObjectId();
  const localFile = `${id.toString()}.mp3`;
  const localCoverFile = `${id.toString()}.webp`;
  const audioPath = path.join(ctx.config.storageDir, 'tracks', localFile);
  const coverPath = path.join(ctx.config.storageDir, 'covers', localCoverFile);
  await fs.writeFile(audioPath, AUDIO);
  await fs.writeFile(coverPath, COVER);
  const track = await createTrackFixture({
    _id: id,
    localFile,
    localCoverFile,
    coverMime: 'image/webp',
    sizeBytes: AUDIO.length,
    sha256: sha256(AUDIO),
  });
  return { track, audioPath, coverPath };
}

async function uploadOrphanGridfs(kind: 'audio' | 'cover'): Promise<Types.ObjectId> {
  const tempPath = path.join(ctx.config.storageDir, 'tmp', `orphan-${kind}.bin`);
  await fs.writeFile(tempPath, AUDIO);
  const id = await uploadFileToGridFS(kind, tempPath, {
    filename: `orphan-${kind}.bin`,
    metadata: { trackId: 'unknown', sha256: sha256(AUDIO), size: AUDIO.length, kind },
  });
  await fs.rm(tempPath, { force: true });
  return id;
}

async function startReconcile(body: Record<string, unknown> = {}): Promise<string> {
  const res = await agent.post('/api/v1/storage/reconcile').send(body);
  expect(res.status, JSON.stringify(res.body)).toBe(202);
  expect(Object.keys(res.body)).toEqual(['jobId']);
  return res.body.jobId as string;
}

async function waitForJob(jobId: string): Promise<JobDoc> {
  return waitFor(async () => {
    const job = await JobModel.findById(jobId).exec();
    return job && job.status !== 'queued' && job.status !== 'running' ? job : null;
  });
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
  for (const subdir of ['tracks', 'covers', 'tmp', 'quarantine']) {
    await clearDir(path.join(ctx.config.storageDir, subdir));
  }
});

describe('storage reconciliation', () => {
  it('reports orphan local files, orphan GridFS files, and missing local files without changing anything', async () => {
    const { track } = await createTrackWithFiles();
    const missingTrack = await createTrackFixture({
      localFile: 'missing-audio.mp3',
      localCoverFile: null,
      sizeBytes: 10,
      storageState: 'local_only',
    });
    const orphanAudio = path.join(ctx.config.storageDir, 'tracks', 'orphan.mp3');
    const orphanCover = path.join(ctx.config.storageDir, 'covers', 'orphan.webp');
    await fs.writeFile(orphanAudio, Buffer.from('orphan-audio'));
    await fs.writeFile(orphanCover, Buffer.from('orphan-cover'));
    const orphanGridfsId = await uploadOrphanGridfs('audio');

    const jobId = await startReconcile();
    const job = await waitForJob(jobId);
    expect(job.type).toBe('reconcile');
    expect(job.status).toBe('completed');
    const result = job.result as {
      apply: boolean;
      report: {
        trackCount: number;
        summary: Record<string, number>;
        orphans: { local: Array<{ kind: string; file: string; sizeBytes: number }>; gridfs: Array<{ kind: string; id: string; sizeBytes: number }> };
        missing: { local: Array<{ kind: string; trackId: string; file: string }>; gridfs: Array<Record<string, unknown>> };
      };
      actions: { quarantinedLocal: unknown[]; deletedGridfs: unknown[]; errors: unknown[] };
    };
    expect(result.apply).toBe(false);
    expect(result.report.trackCount).toBe(2);
    expect(result.report.summary).toMatchObject({
      orphanLocal: 2,
      orphanGridfs: 1,
      missingLocal: 1,
      missingGridfs: 0,
    });
    expect(result.report.orphans.local).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ kind: 'audio', file: 'orphan.mp3', sizeBytes: 12 }),
        expect.objectContaining({ kind: 'cover', file: 'orphan.webp', sizeBytes: 12 }),
      ]),
    );
    expect(result.report.orphans.gridfs).toEqual([
      expect.objectContaining({ kind: 'audio', id: orphanGridfsId.toString() }),
    ]);
    expect(result.report.missing.local).toEqual([
      { kind: 'audio', trackId: missingTrack._id.toString(), file: 'missing-audio.mp3' },
    ]);
    expect(result.actions).toEqual({ quarantinedLocal: [], deletedGridfs: [], errors: [] });

    expect(await fs.readFile(orphanAudio)).toEqual(Buffer.from('orphan-audio'));
    expect(await fs.readFile(orphanCover)).toEqual(Buffer.from('orphan-cover'));
    expect(await getGridFSFileInfo('audio', orphanGridfsId)).not.toBeNull();
    expect(await TrackModel.findById(track._id)).not.toBeNull();
  });

  it('quarantines local orphans and deletes GridFS orphans only when apply is confirmed', async () => {
    const { audioPath, coverPath } = await createTrackWithFiles();
    const missingTrack = await createTrackFixture({
      localFile: 'missing-audio.mp3',
      localCoverFile: null,
    });
    const orphanAudioPath = path.join(ctx.config.storageDir, 'tracks', 'orphan.mp3');
    const orphanCoverPath = path.join(ctx.config.storageDir, 'covers', 'orphan.webp');
    await fs.writeFile(orphanAudioPath, Buffer.from('orphan-audio'));
    await fs.writeFile(orphanCoverPath, Buffer.from('orphan-cover'));
    const orphanGridfsId = await uploadOrphanGridfs('audio');
    const orphanCoverGridfsId = await uploadOrphanGridfs('cover');

    const job = await waitForJob(await startReconcile({ apply: true }));
    expect(job.status).toBe('completed');
    const result = job.result as {
      apply: boolean;
      report: { summary: Record<string, number> };
      actions: {
        quarantinedLocal: Array<{ kind: string; file: string; quarantineFile: string; sizeBytes: number }>;
        deletedGridfs: Array<{ kind: string; id: string }>;
        errors: unknown[];
      };
    };
    expect(result.apply).toBe(true);
    expect(result.report.summary).toMatchObject({
      orphanLocal: 2,
      orphanGridfs: 2,
      missingLocal: 1,
      missingGridfs: 0,
    });
    expect(result.actions.errors).toEqual([]);
    expect(result.actions.quarantinedLocal).toEqual(
      expect.arrayContaining([
        expect.objectContaining({
          kind: 'audio',
          file: 'orphan.mp3',
          quarantineFile: 'quarantine/tracks/orphan.mp3',
        }),
        expect.objectContaining({
          kind: 'cover',
          file: 'orphan.webp',
          quarantineFile: 'quarantine/covers/orphan.webp',
        }),
      ]),
    );
    expect(result.actions.deletedGridfs).toEqual(
      expect.arrayContaining([
        { kind: 'audio', id: orphanGridfsId.toString() },
        { kind: 'cover', id: orphanCoverGridfsId.toString() },
      ]),
    );

    await expect(fs.access(orphanAudioPath)).rejects.toThrow();
    await expect(fs.access(orphanCoverPath)).rejects.toThrow();
    expect(
      await fs.readFile(path.join(ctx.config.storageDir, 'quarantine', 'tracks', 'orphan.mp3')),
    ).toEqual(Buffer.from('orphan-audio'));
    expect(
      await fs.readFile(path.join(ctx.config.storageDir, 'quarantine', 'covers', 'orphan.webp')),
    ).toEqual(Buffer.from('orphan-cover'));
    expect(await getGridFSFileInfo('audio', orphanGridfsId)).toBeNull();
    expect(await getGridFSFileInfo('cover', orphanCoverGridfsId)).toBeNull();

    // Referenced track files are untouched; the missing track remains reported.
    expect(await fs.readFile(audioPath)).toEqual(AUDIO);
    expect(await fs.readFile(coverPath)).toEqual(COVER);
    expect(await TrackModel.exists({ _id: missingTrack._id })).toBeTruthy();

    const followUp = await waitForJob(await startReconcile({ apply: true }));
    expect(followUp.status).toBe('completed');
    const followUpResult = followUp.result as { report: { summary: Record<string, number> } };
    expect(followUpResult.report.summary).toMatchObject({
      orphanLocal: 0,
      orphanGridfs: 0,
      missingLocal: 1,
      missingGridfs: 0,
    });
  });

  it('reports orphan GridFS covers and missing GridFS files', async () => {
    const { track } = await createTrackWithFiles();
    const missingAudioId = new Types.ObjectId();
    const missingCoverId = new Types.ObjectId();
    await TrackModel.updateOne(
      { _id: track._id },
      { $set: { gridfsAudioId: missingAudioId, gridfsCoverId: missingCoverId } },
    ).exec();
    const orphanCoverGridfsId = await uploadOrphanGridfs('cover');

    const job = await waitForJob(await startReconcile());
    expect(job.status).toBe('completed');
    const result = job.result as {
      report: {
        orphans: { gridfs: Array<{ kind: string; id: string }> };
        missing: { gridfs: Array<{ kind: string; trackId: string; id: string }> };
      };
    };
    expect(result.report.orphans.gridfs).toEqual([
      expect.objectContaining({ kind: 'cover', id: orphanCoverGridfsId.toString() }),
    ]);
    expect(result.report.missing.gridfs).toEqual(
      expect.arrayContaining([
        { kind: 'audio', trackId: track._id.toString(), id: missingAudioId.toString() },
        { kind: 'cover', trackId: track._id.toString(), id: missingCoverId.toString() },
      ]),
    );
    // Detach ids so cleanup cannot leak into other tests.
    await TrackModel.updateOne(
      { _id: track._id },
      { $set: { gridfsAudioId: null, gridfsCoverId: null } },
    ).exec();
    await deleteGridFSFile('cover', orphanCoverGridfsId);
  });

  it('requires authentication and rejects invalid reconcile bodies', async () => {
    const anonymous = await request(ctx.app).post('/api/v1/storage/reconcile').send({});
    expect(anonymous.status).toBe(401);
    const invalid = await agent
      .post('/api/v1/storage/reconcile')
      .send({ apply: 'yes' });
    expect(invalid.status).toBe(400);
    expect(invalid.body.error.code).toBe('VALIDATION_ERROR');
  });
});
