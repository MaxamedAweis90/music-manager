import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import mongoose, { Types } from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { JobModel, type JobDoc } from '../src/models/Job.js';
import { TrackModel, type TrackDoc } from '../src/models/Track.js';
import { getGridFSFileInfo, hashGridFSFile } from '../src/services/storage/gridfs.js';
import { authenticateTestAgent } from './helpers/authAgent.js';
import { createTrackFixture, type TrackFixtureOverrides } from './helpers/trackFixtures.js';
import { createTestContext, type TestContext } from './helpers/testContext.js';

const PASSWORD = 'correct-horse-battery-staple';
const MISSING_ID = '64b7f0c2a1b2c3d4e5f60000';
const AUDIO_BYTES = Buffer.from(
  Array.from({ length: 1200 }, (_, index) => (index * 7) % 251),
);
const COVER_BYTES = Buffer.from('RIFF-fake-webp-cover-bytes-for-sync');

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
  let lastError: unknown;
  while (Date.now() < deadline) {
    try {
      const value = await check();
      if (value) return value;
    } catch (error) {
      lastError = error;
    }
    await delay(intervalMs);
  }
  throw new Error(
    `Timed out waiting for condition${lastError ? `: ${String(lastError)}` : ''}`,
  );
}

function parseBinary(
  res: request.Response,
  callback: (error: Error | null, body?: Buffer) => void,
): void {
  const chunks: Buffer[] = [];
  res.on('data', (chunk: Buffer | string) => {
    chunks.push(typeof chunk === 'string' ? Buffer.from(chunk) : chunk);
  });
  res.on('end', () => callback(null, Buffer.concat(chunks)));
}

async function binaryRequest(
  url: string,
  options: {
    method?: 'get' | 'head';
    headers?: Record<string, string>;
  } = {},
): Promise<request.Response> {
  let req = options.method === 'head' ? agent.head(url) : agent.get(url);
  for (const [name, value] of Object.entries(options.headers ?? {})) {
    req = req.set(name, value);
  }
  return req.buffer(true).parse(parseBinary);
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

async function createLocalTrack(
  overrides: TrackFixtureOverrides = {},
  options: { withCover?: boolean; corruptAudio?: boolean; corruptCover?: boolean } = {},
): Promise<TrackDoc> {
  const withCover = options.withCover ?? true;
  const id = overrides._id ?? new Types.ObjectId();
  const localFile = overrides.localFile ?? `${id.toString()}.mp3`;
  const localCoverFile = withCover
    ? (overrides.localCoverFile ?? `${id.toString()}.webp`)
    : null;
  const audioBytes = options.corruptAudio
    ? Buffer.from(AUDIO_BYTES.map((value, index) => (index === 0 ? value ^ 0xff : value)))
    : AUDIO_BYTES;
  const coverBytes = options.corruptCover
    ? Buffer.from(COVER_BYTES.map((value, index) => (index === 0 ? value ^ 0xff : value)))
    : COVER_BYTES;

  if (!localFile.includes('..')) {
    await fs.writeFile(path.join(ctx.config.storageDir, 'tracks', localFile), audioBytes);
  }
  if (withCover && localCoverFile && !localCoverFile.includes('..')) {
    await fs.writeFile(
      path.join(ctx.config.storageDir, 'covers', localCoverFile),
      coverBytes,
    );
  }

  return createTrackFixture({
    _id: id,
    localFile,
    localCoverFile,
    coverMime: withCover ? 'image/webp' : null,
    sizeBytes: AUDIO_BYTES.length,
    sha256: sha256(AUDIO_BYTES),
    format: 'mp3',
    storageState: 'local_only',
    gridfsAudioId: null,
    gridfsCoverId: null,
    ...overrides,
  });
}

async function startStorageAction(
  trackId: Types.ObjectId | string,
  action: string,
): Promise<string> {
  const res = await agent.post(
    `/api/v1/tracks/${trackId.toString()}/storage/${action}`,
  );
  expect(res.status, JSON.stringify(res.body)).toBe(202);
  expect(Object.keys(res.body)).toEqual(['jobId']);
  return res.body.jobId as string;
}

async function waitForJob(jobId: string): Promise<JobDoc> {
  return waitFor(async () => {
    const job = await JobModel.findById(jobId).exec();
    return job && (job.status === 'completed' || job.status === 'failed')
      ? job
      : null;
  });
}

async function runStorageAction(
  trackId: Types.ObjectId | string,
  action: string,
): Promise<JobDoc> {
  const jobId = await startStorageAction(trackId, action);
  return waitForJob(jobId);
}

async function getTrackDoc(trackId: Types.ObjectId | string): Promise<TrackDoc> {
  const track = await TrackModel.findById(trackId).lean().exec();
  if (!track) throw new Error('Track not found');
  return track;
}

async function localAudioPath(track: TrackDoc): Promise<string | null> {
  if (!track.localFile) return null;
  return path.join(ctx.config.storageDir, 'tracks', track.localFile);
}

async function localCoverPath(track: TrackDoc): Promise<string | null> {
  if (!track.localCoverFile) return null;
  return path.join(ctx.config.storageDir, 'covers', track.localCoverFile);
}

async function expectMissing(filePath: string | null): Promise<void> {
  if (!filePath) return;
  await expect(fs.access(filePath)).rejects.toThrow();
}

async function gridfsFileCount(bucketPrefix: string): Promise<number> {
  const db = mongoose.connection.db;
  if (!db) throw new Error('No database connection');
  return db.collection(`${bucketPrefix}.files`).countDocuments();
}

async function gridfsChunkCount(bucketPrefix: string): Promise<number> {
  const db = mongoose.connection.db;
  if (!db) throw new Error('No database connection');
  return db.collection(`${bucketPrefix}.chunks`).countDocuments();
}

async function tmpEntries(): Promise<string[]> {
  return fs.readdir(path.join(ctx.config.storageDir, 'tmp'));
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

describe('storage sync lifecycle', () => {
  it('runs local_only -> synced -> db_only -> synced with verified GridFS and range streaming', async () => {
    const track = await createLocalTrack();
    const audioPath = await localAudioPath(track);
    const coverPath = await localCoverPath(track);
    const trackId = track._id.toString();
    const db = mongoose.connection.db!;

    const pushJob = await runStorageAction(trackId, 'push');
    expect(pushJob.status).toBe('completed');
    expect(pushJob.error).toBeNull();
    expect(pushJob.result).toEqual({
      trackId,
      action: 'push',
      storageState: 'synced',
    });

    let doc = await getTrackDoc(trackId);
    expect(doc.storageState).toBe('synced');
    expect(doc.gridfsAudioId).toBeInstanceOf(Types.ObjectId);
    expect(doc.gridfsCoverId).toBeInstanceOf(Types.ObjectId);
    expect(doc.localFile).toBe(track.localFile);
    expect(doc.localCoverFile).toBe(track.localCoverFile);
    expect(await fs.readFile(audioPath!)).toEqual(AUDIO_BYTES);
    expect(await fs.readFile(coverPath!)).toEqual(COVER_BYTES);

    const audioFiles = await db.collection('audio.files').find({}).toArray();
    expect(audioFiles).toHaveLength(1);
    expect(audioFiles[0]).toMatchObject({
      _id: doc.gridfsAudioId,
      length: AUDIO_BYTES.length,
      metadata: {
        trackId,
        sha256: sha256(AUDIO_BYTES),
        size: AUDIO_BYTES.length,
        kind: 'audio',
      },
    });
    const coverFiles = await db.collection('covers.files').find({}).toArray();
    expect(coverFiles).toHaveLength(1);
    expect(coverFiles[0]).toMatchObject({
      _id: doc.gridfsCoverId,
      length: COVER_BYTES.length,
      metadata: {
        trackId,
        sha256: sha256(COVER_BYTES),
        size: COVER_BYTES.length,
        kind: 'cover',
      },
    });
    expect(await hashGridFSFile('audio', doc.gridfsAudioId!)).toEqual({
      sha256: sha256(AUDIO_BYTES),
      sizeBytes: AUDIO_BYTES.length,
    });
    expect(await hashGridFSFile('cover', doc.gridfsCoverId!)).toEqual({
      sha256: sha256(COVER_BYTES),
      sizeBytes: COVER_BYTES.length,
    });
    expect(await tmpEntries()).toEqual([]);

    const offloadJob = await runStorageAction(trackId, 'offload');
    expect(offloadJob.status).toBe('completed');
    expect(offloadJob.error).toBeNull();
    expect(offloadJob.result).toEqual({
      trackId,
      action: 'offload',
      storageState: 'db_only',
    });

    doc = await getTrackDoc(trackId);
    expect(doc.storageState).toBe('db_only');
    expect(doc.localFile).toBeNull();
    expect(doc.localCoverFile).toBeNull();
    expect(doc.gridfsAudioId).toBeInstanceOf(Types.ObjectId);
    expect(doc.gridfsCoverId).toBeInstanceOf(Types.ObjectId);
    await expectMissing(audioPath);
    await expectMissing(coverPath);
    expect(await gridfsFileCount('audio')).toBe(1);
    expect(await gridfsFileCount('covers')).toBe(1);
    expect(await tmpEntries()).toEqual([]);

    const rangeRes = await binaryRequest(`/api/v1/tracks/${trackId}/stream`, {
      headers: { Range: 'bytes=10-29' },
    });
    expect(rangeRes.status).toBe(206);
    expect(rangeRes.headers['accept-ranges']).toBe('bytes');
    expect(rangeRes.headers['content-range']).toBe(
      `bytes 10-29/${AUDIO_BYTES.length}`,
    );
    expect(rangeRes.headers['content-length']).toBe('20');
    expect(rangeRes.headers['content-type']).toBe('audio/mpeg');
    expect(rangeRes.body).toEqual(AUDIO_BYTES.subarray(10, 30));

    const fullRes = await binaryRequest(`/api/v1/tracks/${trackId}/stream`);
    expect(fullRes.status).toBe(200);
    expect(fullRes.headers['content-length']).toBe(String(AUDIO_BYTES.length));
    expect(fullRes.body).toEqual(AUDIO_BYTES);

    const coverRes = await binaryRequest(`/api/v1/tracks/${trackId}/cover`);
    expect(coverRes.status).toBe(200);
    expect(coverRes.headers['content-type']).toBe('image/webp');
    expect(coverRes.headers['content-length']).toBe(String(COVER_BYTES.length));
    expect(coverRes.headers['cache-control']).toBe('private, max-age=86400');
    expect(coverRes.headers['etag']).toBeTruthy();
    expect(coverRes.body).toEqual(COVER_BYTES);

    const conditional = await agent
      .get(`/api/v1/tracks/${trackId}/cover`)
      .set('If-None-Match', coverRes.headers['etag'] as string);
    expect(conditional.status).toBe(304);
    expect(conditional.text).toBe('');

    const pullJob = await runStorageAction(trackId, 'pull');
    expect(pullJob.status).toBe('completed');
    expect(pullJob.error).toBeNull();
    expect(pullJob.result).toEqual({
      trackId,
      action: 'pull',
      storageState: 'synced',
    });

    doc = await getTrackDoc(trackId);
    expect(doc.storageState).toBe('synced');
    expect(doc.localFile).toBe(track.localFile);
    expect(doc.localCoverFile).toBe(track.localCoverFile);
    expect(await fs.readFile((await localAudioPath(doc))!)).toEqual(AUDIO_BYTES);
    expect(await fs.readFile((await localCoverPath(doc))!)).toEqual(COVER_BYTES);
    expect(await gridfsFileCount('audio')).toBe(1);
    expect(await gridfsFileCount('covers')).toBe(1);
    expect(await tmpEntries()).toEqual([]);
  });

  it('is idempotent for repeated push, pull, and offload jobs', async () => {
    const track = await createLocalTrack();
    const trackId = track._id.toString();

    const firstPush = await runStorageAction(trackId, 'push');
    expect(firstPush.status).toBe('completed');
    let doc = await getTrackDoc(trackId);
    const audioId = doc.gridfsAudioId!.toString();
    const coverId = doc.gridfsCoverId!.toString();
    const audioChunks = await gridfsChunkCount('audio');
    const coverChunks = await gridfsChunkCount('covers');
    const audioPath = await localAudioPath(doc);

    const secondPush = await runStorageAction(trackId, 'push');
    expect(secondPush.status).toBe('completed');
    expect(secondPush.result).toMatchObject({ storageState: 'synced' });
    doc = await getTrackDoc(trackId);
    expect(doc.gridfsAudioId!.toString()).toBe(audioId);
    expect(doc.gridfsCoverId!.toString()).toBe(coverId);
    expect(await gridfsFileCount('audio')).toBe(1);
    expect(await gridfsFileCount('covers')).toBe(1);
    expect(await gridfsChunkCount('audio')).toBe(audioChunks);
    expect(await gridfsChunkCount('covers')).toBe(coverChunks);
    expect(await fs.readFile(audioPath!)).toEqual(AUDIO_BYTES);

    const firstPullWhileSynced = await runStorageAction(trackId, 'pull');
    expect(firstPullWhileSynced.status).toBe('completed');
    expect(firstPullWhileSynced.result).toMatchObject({ storageState: 'synced' });
    expect(await gridfsFileCount('audio')).toBe(1);
    expect(await gridfsFileCount('covers')).toBe(1);
    expect(await fs.readFile(audioPath!)).toEqual(AUDIO_BYTES);

    const offload = await runStorageAction(trackId, 'offload');
    expect(offload.status).toBe('completed');
    expect(offload.result).toMatchObject({ storageState: 'db_only' });

    const secondOffload = await runStorageAction(trackId, 'offload');
    expect(secondOffload.status).toBe('completed');
    expect(secondOffload.result).toMatchObject({ storageState: 'db_only' });
    doc = await getTrackDoc(trackId);
    expect(doc.storageState).toBe('db_only');
    expect(await gridfsFileCount('audio')).toBe(1);
    expect(await gridfsFileCount('covers')).toBe(1);
    expect(await gridfsChunkCount('audio')).toBe(audioChunks);
    expect(await gridfsChunkCount('covers')).toBe(coverChunks);

    const pull = await runStorageAction(trackId, 'pull');
    expect(pull.status).toBe('completed');
    expect(pull.result).toMatchObject({ storageState: 'synced' });
    const secondPullWhileSynced = await runStorageAction(trackId, 'pull');
    expect(secondPullWhileSynced.status).toBe('completed');
    expect(await gridfsFileCount('audio')).toBe(1);
    expect(await tmpEntries()).toEqual([]);
  });

  it('combines push and offload for offload on a local_only track', async () => {
    const track = await createLocalTrack();
    const trackId = track._id.toString();
    const audioPath = await localAudioPath(track);
    const coverPath = await localCoverPath(track);

    const job = await runStorageAction(trackId, 'offload');
    expect(job.status).toBe('completed');
    expect(job.error).toBeNull();
    expect(job.result).toEqual({
      trackId,
      action: 'offload',
      storageState: 'db_only',
    });

    const doc = await getTrackDoc(trackId);
    expect(doc.storageState).toBe('db_only');
    expect(doc.gridfsAudioId).toBeInstanceOf(Types.ObjectId);
    expect(doc.gridfsCoverId).toBeInstanceOf(Types.ObjectId);
    expect(doc.localFile).toBeNull();
    expect(doc.localCoverFile).toBeNull();
    await expectMissing(audioPath);
    await expectMissing(coverPath);
    expect(await gridfsFileCount('audio')).toBe(1);
    expect(await gridfsFileCount('covers')).toBe(1);
    expect(await tmpEntries()).toEqual([]);
  });

  it('aborts offload without deleting local files when GridFS audio is corrupted', async () => {
    const track = await createLocalTrack();
    const trackId = track._id.toString();
    const audioPath = await localAudioPath(track);
    const coverPath = await localCoverPath(track);

    const push = await runStorageAction(trackId, 'push');
    expect(push.status).toBe('completed');
    let doc = await getTrackDoc(trackId);
    const audioId = doc.gridfsAudioId!;

    const db = mongoose.connection.db!;
    const chunk = await db
      .collection('audio.chunks')
      .findOne({ files_id: audioId, n: 0 });
    expect(chunk).not.toBeNull();
    const originalData = Buffer.from(
      (chunk!.data as mongoose.mongo.Binary).buffer,
    );
    const corruptedData = Buffer.from(originalData);
    corruptedData[0] = corruptedData[0]! ^ 0xff;
    await db.collection('audio.chunks').updateOne(
      { _id: chunk!._id },
      { $set: { data: new mongoose.mongo.Binary(corruptedData) } },
    );

    const offload = await runStorageAction(trackId, 'offload');
    expect(offload.status).toBe('failed');
    expect(offload.error?.code).toBe('STORAGE_VERIFICATION_FAILED');

    expect(await fs.readFile(audioPath!)).toEqual(AUDIO_BYTES);
    expect(await fs.readFile(coverPath!)).toEqual(COVER_BYTES);
    doc = await getTrackDoc(trackId);
    expect(doc.storageState).toBe('local_only');
    expect(doc.localFile).toBe(track.localFile);
    expect(doc.gridfsAudioId).toBeNull();
    expect(doc.gridfsCoverId).toBeNull();
    expect(await tmpEntries()).toEqual([]);
  });

  it('cleans up partial uploads and repairs the record when local audio fails verification on push', async () => {
    const track = await createLocalTrack({}, { corruptAudio: true });
    const trackId = track._id.toString();
    const audioPath = await localAudioPath(track);

    const push = await runStorageAction(trackId, 'push');
    expect(push.status).toBe('failed');
    expect(push.error?.code).toBe('STORAGE_VERIFICATION_FAILED');

    expect(await fs.readFile(audioPath!)).not.toEqual(AUDIO_BYTES);
    expect(await gridfsFileCount('audio')).toBe(0);
    expect(await gridfsChunkCount('audio')).toBe(0);
    expect(await gridfsFileCount('covers')).toBe(0);
    const doc = await getTrackDoc(trackId);
    expect(doc.storageState).toBe('local_only');
    expect(doc.localFile).toBeNull();
    expect(doc.gridfsAudioId).toBeNull();
    expect(await tmpEntries()).toEqual([]);
  });

  it('rejects invalid transitions and validates storage action requests', async () => {
    const local = await createLocalTrack();
    const localId = local._id.toString();
    const invalidPull = await agent.post(`/api/v1/tracks/${localId}/storage/pull`);
    expect(invalidPull.status).toBe(409);
    expect(invalidPull.body).toEqual({
      error: {
        code: 'INVALID_STORAGE_TRANSITION',
        message: 'Cannot pull a track in storage state local_only',
      },
    });
    expect(await JobModel.countDocuments()).toBe(0);

    const dbOnly = await createTrackFixture({
      storageState: 'db_only',
      localFile: null,
      localCoverFile: null,
      gridfsAudioId: new Types.ObjectId(),
    });
    const invalidPush = await agent.post(
      `/api/v1/tracks/${dbOnly._id.toString()}/storage/push`,
    );
    expect(invalidPush.status).toBe(409);
    expect(invalidPush.body.error.code).toBe('INVALID_STORAGE_TRANSITION');
    expect(await JobModel.countDocuments()).toBe(0);

    const invalidAction = await agent.post(`/api/v1/tracks/${localId}/storage/sync`);
    expect(invalidAction.status).toBe(400);
    expect(invalidAction.body.error.code).toBe('VALIDATION_ERROR');

    const badId = await agent.post('/api/v1/tracks/not-an-id/storage/push');
    expect(badId.status).toBe(400);
    expect(badId.body.error.code).toBe('VALIDATION_ERROR');

    const missing = await agent.post(`/api/v1/tracks/${MISSING_ID}/storage/push`);
    expect(missing.status).toBe(404);
    expect(missing.body).toEqual({
      error: { code: 'TRACK_NOT_FOUND', message: 'Track not found' },
    });

    const anonymous = request(ctx.app);
    for (const action of ['push', 'pull', 'offload']) {
      const res = await anonymous.post(`/api/v1/tracks/${localId}/storage/${action}`);
      expect(res.status).toBe(401);
      expect(res.body.error.code).toBe('UNAUTHENTICATED');
    }
  });

  it('reconciles db_only streaming with 206 and cover fallback after offload', async () => {
    const track = await createLocalTrack({ format: 'opus', preset: 'opus_96' });
    const trackId = track._id.toString();
    const offload = await runStorageAction(trackId, 'offload');
    expect(offload.status).toBe('completed');

    const info = await getGridFSFileInfo('audio', (await getTrackDoc(trackId)).gridfsAudioId!);
    expect(info?.length).toBe(AUDIO_BYTES.length);

    const partial = await binaryRequest(`/api/v1/tracks/${trackId}/stream`, {
      headers: { Range: 'bytes=-40' },
    });
    expect(partial.status).toBe(206);
    expect(partial.headers['content-type']).toBe('audio/ogg');
    expect(partial.headers['content-range']).toBe(
      `bytes ${AUDIO_BYTES.length - 40}-${AUDIO_BYTES.length - 1}/${AUDIO_BYTES.length}`,
    );
    expect(partial.headers['content-length']).toBe('40');
    expect(partial.body).toEqual(AUDIO_BYTES.subarray(AUDIO_BYTES.length - 40));

    const unsatisfiable = await agent
      .get(`/api/v1/tracks/${trackId}/stream`)
      .set('Range', `bytes=${AUDIO_BYTES.length}-`);
    expect(unsatisfiable.status).toBe(416);
    expect(unsatisfiable.headers['content-range']).toBe(
      `bytes */${AUDIO_BYTES.length}`,
    );
    expect(unsatisfiable.body.error.code).toBe('RANGE_NOT_SATISFIABLE');
  });
});

describe('DELETE /api/v1/tracks/:id files', () => {
  it('removes local files, GridFS files, and the track record safely', async () => {
    const track = await createLocalTrack();
    const other = await createLocalTrack();
    const trackId = track._id.toString();
    const audioPath = await localAudioPath(track);
    const coverPath = await localCoverPath(track);

    const push = await runStorageAction(trackId, 'push');
    expect(push.status).toBe('completed');
    expect(await gridfsFileCount('audio')).toBe(1);
    expect(await gridfsFileCount('covers')).toBe(1);
    expect(await gridfsChunkCount('audio')).toBeGreaterThan(0);
    expect(await gridfsChunkCount('covers')).toBeGreaterThan(0);

    const res = await agent.delete(`/api/v1/tracks/${trackId}`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true });
    expect(await TrackModel.findById(trackId).lean().exec()).toBeNull();
    await expectMissing(audioPath);
    await expectMissing(coverPath);
    expect(await gridfsFileCount('audio')).toBe(0);
    expect(await gridfsFileCount('covers')).toBe(0);
    expect(await gridfsChunkCount('audio')).toBe(0);
    expect(await gridfsChunkCount('covers')).toBe(0);
    expect(await TrackModel.findById(other._id).lean().exec()).not.toBeNull();
    expect(await fs.readFile((await localAudioPath(other))!)).toEqual(AUDIO_BYTES);

    const second = await agent.delete(`/api/v1/tracks/${trackId}`);
    expect(second.status).toBe(404);
  });

  it('removes db_only GridFS files and never deletes paths outside storage', async () => {
    const track = await createLocalTrack();
    const trackId = track._id.toString();
    const offload = await runStorageAction(trackId, 'offload');
    expect(offload.status).toBe('completed');
    expect(await gridfsFileCount('audio')).toBe(1);
    expect(await gridfsFileCount('covers')).toBe(1);

    const dbOnlyDelete = await agent.delete(`/api/v1/tracks/${trackId}`);
    expect(dbOnlyDelete.status).toBe(200);
    expect(await gridfsFileCount('audio')).toBe(0);
    expect(await gridfsFileCount('covers')).toBe(0);

    const outsidePath = path.join(ctx.config.storageDir, 'outside.mp3');
    await fs.writeFile(outsidePath, 'keep me');
    const traversal = await createTrackFixture({
      localFile: '../outside.mp3',
      localCoverFile: '../outside.webp',
      storageState: 'local_only',
    });
    const traversalDelete = await agent.delete(
      `/api/v1/tracks/${traversal._id.toString()}`,
    );
    expect(traversalDelete.status).toBe(200);
    expect(await fs.readFile(outsidePath, 'utf8')).toBe('keep me');
    expect(await TrackModel.findById(traversal._id).lean().exec()).toBeNull();
  });
});
