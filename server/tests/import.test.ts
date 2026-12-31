import crypto from 'node:crypto';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs/promises';
import path from 'node:path';
import { Types } from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { DownloadHistoryModel } from '../src/models/DownloadHistory.js';
import { JobModel, type JobDoc } from '../src/models/Job.js';
import { TrackModel } from '../src/models/Track.js';
import type { JobEventHub } from '../src/services/jobs/sseHub.js';
import { authenticateTestAgent } from './helpers/authAgent.js';
import { createFakeMediaEnv, type FakeMediaEnv } from './helpers/fakeYtDlp.js';
import { createTestContext, type TestContext } from './helpers/testContext.js';

const PASSWORD = 'correct-horse-battery-staple';
const MISSING_ID = '64b7f0c2a1b2c3d4e5f60000';

interface SseEvent {
  event: string;
  data: Record<string, unknown>;
}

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

function parseSse(text: string): SseEvent[] {
  const events: SseEvent[] = [];
  for (const block of text.split('\n\n')) {
    const trimmed = block.trim();
    if (!trimmed || trimmed.startsWith(':')) continue;
    let event = '';
    let data = '';
    for (const line of trimmed.split('\n')) {
      if (line.startsWith('event:')) event = line.slice('event:'.length).trim();
      else if (line.startsWith('data:')) data += line.slice('data:'.length).trim();
    }
    if (!event || !data) continue;
    events.push({ event, data: JSON.parse(data) as Record<string, unknown> });
  }
  return events;
}

interface FfprobeJson {
  streams: Array<Record<string, unknown>>;
  format?: Record<string, unknown>;
}

function ffprobeJson(filePath: string): FfprobeJson {
  const result = spawnSync(
    'ffprobe',
    ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', filePath],
    { encoding: 'utf8' },
  );
  if (result.status !== 0) {
    throw new Error(`ffprobe failed: ${result.stderr}`);
  }
  return JSON.parse(result.stdout) as FfprobeJson;
}

let ctx: TestContext;
let fake: FakeMediaEnv;
let agent: ReturnType<typeof request.agent>;

async function clearDir(dir: string): Promise<void> {
  const entries = await fs.readdir(dir);
  await Promise.all(
    entries
      .filter((entry) => !entry.startsWith('.'))
      .map((entry) => fs.rm(path.join(dir, entry), { recursive: true, force: true })),
  );
}

async function waitForJobStatus(
  jobId: string,
  statuses: string[],
): Promise<JobDoc> {
  return waitFor(async () => {
    const job = await JobModel.findById(jobId).exec();
    return job && statuses.includes(job.status) ? job : null;
  });
}

async function startImport(
  url: string,
  preset: string,
): Promise<string> {
  const res = await agent.post('/api/v1/tracks/import').send({ url, preset });
  expect(res.status).toBe(202);
  expect(Object.keys(res.body)).toEqual(['jobId']);
  expect(typeof res.body.jobId).toBe('string');
  return res.body.jobId as string;
}

beforeAll(async () => {
  fake = await createFakeMediaEnv();
  ctx = await createTestContext({
    STARTER_PASSWORD: PASSWORD,
    YT_DLP_BIN: fake.scriptPath,
  });
  const auth = await authenticateTestAgent(ctx);
  agent = auth.agent;
});

afterAll(async () => {
  await ctx.close();
  await fake.close();
});

beforeEach(async () => {
  await Promise.all([
    TrackModel.deleteMany({}),
    JobModel.deleteMany({}),
    DownloadHistoryModel.deleteMany({}),
  ]);
  for (const subdir of ['tracks', 'covers', 'tmp']) {
    await clearDir(path.join(ctx.config.storageDir, subdir));
  }
  await fake.resetLog();
  await fake.setVideos({});
  await fake.setSearchResults([]);
});

describe('import pipeline routes', () => {
  it('rejects anonymous access to import and job routes', async () => {
    const id = new Types.ObjectId().toString();
    const anonymous = request(ctx.app);
    const responses = await Promise.all([
      anonymous.post('/api/v1/tracks/import').send({
        url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
        preset: 'mp3_128',
      }),
      anonymous.get('/api/v1/jobs'),
      anonymous.get(`/api/v1/jobs/${id}`),
      anonymous.get(`/api/v1/jobs/${id}/events`),
    ]);
    for (const res of responses) {
      expect(res.status).toBe(401);
      expect(res.body).toEqual({
        error: { code: 'UNAUTHENTICATED', message: 'Authentication required' },
      });
    }
  });

  it('rejects invalid URLs and presets without spawning yt-dlp', async () => {
    const invalidUrls = [
      'https://example.com/watch?v=dQw4w9WgXcQ',
      'https://www.youtube.com.evil.com/watch?v=dQw4w9WgXcQ',
      'https://www.youtube.com@evil.com/watch?v=dQw4w9WgXcQ',
      'https://www.youtube.com:8443/watch?v=dQw4w9WgXcQ',
      'ftp://www.youtube.com/watch?v=dQw4w9WgXcQ',
      'not a url',
    ];
    for (const url of invalidUrls) {
      const res = await agent
        .post('/api/v1/tracks/import')
        .send({ url, preset: 'mp3_128' });
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
      expect(res.body.error.details).toEqual(
        expect.arrayContaining([expect.objectContaining({ path: 'url' })]),
      );
    }

    const badPreset = await agent.post('/api/v1/tracks/import').send({
      url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      preset: 'aac_256',
    });
    expect(badPreset.status).toBe(400);
    expect(badPreset.body.error.code).toBe('VALIDATION_ERROR');
    expect(badPreset.body.error.details).toEqual(
      expect.arrayContaining([expect.objectContaining({ path: 'preset' })]),
    );

    const extraField = await agent.post('/api/v1/tracks/import').send({
      url: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
      preset: 'mp3_128',
      extra: true,
    });
    expect(extraField.status).toBe(400);

    expect(await fake.readLog()).toHaveLength(0);
    expect(await JobModel.countDocuments()).toBe(0);
  });

  it('streams job lifecycle events and commits a verified track + WebP cover', async () => {
    const targetKey = 'vidtarget01';
    const targetUrl = `https://www.youtube.com/watch?v=${targetKey}`;
    await fake.setVideos({
      blocker: { mode: 'hang' },
      blocker2: { mode: 'hang' },
      blocker3: { mode: 'hang' },
      [targetKey]: {
        mode: 'normal',
        title: 'Midnight Signal',
        artist: 'The Waves',
        album: 'Night Drive',
        ext: 'mp3',
        audioFixture: fake.audioFixturePath,
        thumbnail: fake.coverUrl,
        progressSteps: [25, 60, 100],
        progressDelayMs: 5,
      },
    });

    const blockerId = await startImport(
      'https://www.youtube.com/watch?v=blocker',
      'mp3_128',
    );
    const blocker2Id = await startImport(
      'https://www.youtube.com/watch?v=blocker2',
      'mp3_128',
    );
    const blocker3Id = await startImport(
      'https://www.youtube.com/watch?v=blocker3',
      'mp3_128',
    );
    await Promise.all([
      waitForJobStatus(blockerId, ['running']),
      waitForJobStatus(blocker2Id, ['running']),
      waitForJobStatus(blocker3Id, ['running']),
    ]);

    const targetId = await startImport(targetUrl, 'mp3_128');
    const queuedRes = await agent.get(`/api/v1/jobs/${targetId}`);
    expect(queuedRes.status).toBe(200);
    expect(Object.keys(queuedRes.body.job).sort()).toEqual(
      [
        'createdAt',
        'error',
        'finishedAt',
        'id',
        'message',
        'progress',
        'result',
        'stage',
        'startedAt',
        'status',
        'trackId',
        'type',
      ].sort(),
    );
    expect(queuedRes.body.job).toMatchObject({
      id: targetId,
      type: 'import_url',
      status: 'queued',
      stage: 'queued',
      progress: 0,
      message: null,
      trackId: null,
      result: null,
      error: null,
      startedAt: null,
      finishedAt: null,
    });

    const hub = ctx.app.locals.jobEventHub as JobEventHub;
    const ssePromise = agent
      .get(`/api/v1/jobs/${targetId}/events`)
      .then((response) => response);
    await waitFor(async () => hub.listenerCount(targetId) > 0);
    await delay(120);
    const stillQueued = await JobModel.findById(targetId).exec();
    expect(stillQueued?.status).toBe('queued');

    const cancelled = await ctx.jobQueue.cancel(blockerId);
    expect(cancelled).toBe(true);

    const sseRes = await ssePromise;
    expect(sseRes.status).toBe(200);
    expect(sseRes.headers['content-type']).toMatch(/^text\/event-stream/);
    expect(sseRes.headers['cache-control']).toContain('no-cache');

    const events = parseSse(sseRes.text);
    const types = events.map((entry) => entry.event);
    let cursor = -1;
    for (const expected of ['queued', 'downloading', 'transcoding', 'completed']) {
      const index = types.indexOf(expected, cursor + 1);
      expect(index, `expected ${expected} after index ${cursor}: ${types.join(',')}`).toBeGreaterThan(
        cursor,
      );
      cursor = index;
    }
    for (const entry of events) {
      expect(entry.data.jobId).toBe(targetId);
      expect(typeof entry.data.stage).toBe('string');
      expect(typeof entry.data.progress).toBe('number');
    }
    expect(
      events.some(
        (entry) => entry.event === 'downloading' && entry.data.progress === 60,
      ),
    ).toBe(true);
    const transcoding = events.filter((entry) => entry.event === 'transcoding');
    expect(transcoding.length).toBeGreaterThan(0);
    expect(transcoding.at(-1)?.data.progress).toBe(100);
    const completedEvent = events.at(-1)!;
    expect(completedEvent.event).toBe('completed');
    expect(completedEvent.data).toMatchObject({ stage: 'completed', progress: 100 });

    const blocker = await JobModel.findById(blockerId).exec();
    expect(blocker?.status).toBe('cancelled');
    expect(blocker?.stage).toBe('cancelled');
    expect(blocker?.error?.code).toBe('JOB_CANCELLED');
    await expect(
      fs.access(path.join(ctx.config.storageDir, 'tmp', blockerId)),
    ).rejects.toThrow();

    const jobRes = await agent.get(`/api/v1/jobs/${targetId}`);
    expect(jobRes.status).toBe(200);
    const job = jobRes.body.job as Record<string, unknown>;
    const trackId = job.trackId as string;
    expect(job).toMatchObject({
      status: 'completed',
      stage: 'completed',
      progress: 100,
      message: null,
      error: null,
      result: { trackId },
    });
    expect(completedEvent.data.trackId).toBe(trackId);
    expect(typeof job.startedAt).toBe('string');
    expect(typeof job.finishedAt).toBe('string');

    const trackRes = await agent.get(`/api/v1/tracks/${trackId}`);
    expect(trackRes.status).toBe(200);
    const track = trackRes.body.track as Record<string, unknown>;
    expect(track).toMatchObject({
      id: trackId,
      title: 'Midnight Signal',
      artist: 'The Waves',
      album: 'Night Drive',
      preset: 'mp3_128',
      format: 'mp3',
      storageState: 'local_only',
      sourceUrl: targetUrl,
      sourceId: targetKey,
      hasCover: true,
    });
    expect(track.sizeBytes).toBeGreaterThan(0);
    expect(track.durationSec).toBeGreaterThan(0.9);
    expect(track.durationSec).toBeLessThan(2);
    expect(track.bitrateKbps).toBeGreaterThanOrEqual(120);
    expect(track.bitrateKbps).toBeLessThanOrEqual(136);

    const trackDoc = await TrackModel.findById(trackId).exec();
    expect(trackDoc).not.toBeNull();
    expect(trackDoc!.localFile).toBe(`${trackId}.mp3`);
    expect(trackDoc!.localCoverFile).toBe(`${trackId}.webp`);
    expect(trackDoc!.coverMime).toBe('image/webp');
    expect(trackDoc!.storageState).toBe('local_only');

    const audioPath = path.join(ctx.config.storageDir, 'tracks', trackDoc!.localFile!);
    const coverPath = path.join(ctx.config.storageDir, 'covers', trackDoc!.localCoverFile!);
    const audioBytes = await fs.readFile(audioPath);
    const actualSha = crypto.createHash('sha256').update(audioBytes).digest('hex');
    expect(trackDoc!.sha256).toBe(actualSha);
    expect(trackDoc!.sizeBytes).toBe(audioBytes.length);
    expect(track.sha256).toBe(actualSha);
    expect(track.sizeBytes).toBe(audioBytes.length);

    const coverProbe = ffprobeJson(coverPath);
    const coverStream = coverProbe.streams.find((stream) => stream.codec_type === 'video');
    expect(coverStream?.codec_name).toBe('webp');
    expect(Number(coverStream?.width)).toBeLessThanOrEqual(640);
    expect(Number(coverStream?.height)).toBeLessThanOrEqual(640);
    expect(Number(coverStream?.width)).toBeGreaterThan(0);

    expect(await ctx.jobQueue.cancel(blocker2Id)).toBe(true);
    expect(await ctx.jobQueue.cancel(blocker3Id)).toBe(true);

    expect(await fs.readdir(path.join(ctx.config.storageDir, 'tmp'))).toEqual([]);
    expect(await fs.readdir(path.join(ctx.config.storageDir, 'tracks'))).toEqual([
      `${trackId}.mp3`,
    ]);
    expect(await fs.readdir(path.join(ctx.config.storageDir, 'covers'))).toEqual([
      `${trackId}.webp`,
    ]);
  });

  it('rejects duplicate imports while the same source is in the library or active', async () => {
    await fake.setVideos({
      hangdup: { mode: 'hang' },
    });
    const url = 'https://www.youtube.com/watch?v=hangdup';
    const firstJobId = await startImport(url, 'mp3_128');
    const duplicate = await agent
      .post('/api/v1/tracks/import')
      .send({ url, preset: 'mp3_128' });
    expect(duplicate.status).toBe(409);
    expect(duplicate.body.error).toMatchObject({
      code: 'IMPORT_IN_PROGRESS',
      details: { jobId: firstJobId },
    });
    expect(await JobModel.countDocuments()).toBe(1);
    expect(await ctx.jobQueue.cancel(firstJobId)).toBe(true);
  });

  it('enriches search with downloaded/cloud states and allows re-download after delete', async () => {
    const key = 'searchvid01';
    const url = `https://www.youtube.com/watch?v=${key}`;
    await fake.setVideos({
      [key]: {
        mode: 'normal',
        title: 'Library Search Track',
        artist: 'Search Artist',
        album: 'Search Album',
        audioFixture: fake.audioFixturePath,
        thumbnail: fake.coverUrl,
      },
    });
    await fake.setSearchResults([
      { id: key, title: 'Library Search Track', channel: 'Search Channel', duration: 95 },
    ]);

    const initial = await agent.get('/api/v1/tracks/search?q=library');
    expect(initial.status).toBe(200);
    expect(initial.body.entries).toEqual([
      expect.objectContaining({
        id: key,
        title: 'Library Search Track',
        channel: 'Search Channel',
        duration: 95,
        downloadState: 'not_downloaded',
        trackId: null,
      }),
    ]);

    const firstJobId = await startImport(url, 'mp3_128');
    const firstJob = await waitForJobStatus(firstJobId, ['completed', 'failed']);
    expect(firstJob.status).toBe('completed');
    const firstTrackId = firstJob.trackId!.toString();

    const downloaded = await agent.get('/api/v1/tracks/search?q=library');
    expect(downloaded.body.entries[0]).toMatchObject({
      id: key,
      downloadState: 'downloaded',
      trackId: firstTrackId,
    });

    const blocked = await agent
      .post('/api/v1/tracks/import')
      .send({ url, preset: 'mp3_128' });
    expect(blocked.status).toBe(409);
    expect(blocked.body.error).toMatchObject({
      code: 'TRACK_ALREADY_EXISTS',
      details: { trackId: firstTrackId },
    });
    expect(await JobModel.countDocuments()).toBe(1);

    const deleted = await agent.delete(`/api/v1/tracks/${firstTrackId}`);
    expect(deleted.status).toBe(200);
    expect(await TrackModel.countDocuments()).toBe(0);

    const cloud = await agent.get('/api/v1/tracks/search?q=library');
    expect(cloud.body.entries[0]).toMatchObject({
      id: key,
      downloadState: 'previously_downloaded',
      trackId: null,
    });

    const secondJobId = await startImport(url, 'mp3_128');
    const secondJob = await waitForJobStatus(secondJobId, ['completed', 'failed']);
    expect(secondJob.status).toBe('completed');
    expect(secondJob.trackId).not.toBeNull();
    expect(secondJob.trackId!.toString()).not.toBe(firstTrackId);

    const redownloaded = await agent.get('/api/v1/tracks/search?q=library');
    expect(redownloaded.body.entries[0]).toMatchObject({
      id: key,
      downloadState: 'downloaded',
      trackId: secondJob.trackId!.toString(),
    });
    expect(await DownloadHistoryModel.countDocuments()).toBe(1);
  });

  it('produces the expected output format/bitrate for every preset', async () => {
    const cases = [
      { preset: 'mp3_192', format: 'mp3', codec: 'mp3', minKbps: 185, maxKbps: 200 },
      { preset: 'mp3_128', format: 'mp3', codec: 'mp3', minKbps: 122, maxKbps: 136 },
      { preset: 'opus_96', format: 'opus', codec: 'opus', minKbps: 85, maxKbps: 145 },
      { preset: 'opus_64', format: 'opus', codec: 'opus', minKbps: 55, maxKbps: 96 },
      { preset: 'copy', format: 'mp3', codec: 'mp3', minKbps: 120, maxKbps: 135 },
    ];
    const videos: Record<string, Record<string, unknown>> = {};
    for (const testCase of cases) {
      videos[`preset_${testCase.preset}`] = {
        mode: 'normal',
        title: `Track ${testCase.preset}`,
        artist: 'Preset Artist',
        album: 'Preset Album',
        ext: 'mp3',
        audioFixture: fake.audioFixturePath,
        thumbnail: fake.coverUrl,
        progressSteps: [50, 100],
      };
    }
    await fake.setVideos(videos);

    for (const testCase of cases) {
      const key = `preset_${testCase.preset}`;
      const url = `https://www.youtube.com/watch?v=${key}`;
      const jobId = await startImport(url, testCase.preset);
      const job = await waitForJobStatus(jobId, ['completed', 'failed']);
      expect(job.status, `job ${testCase.preset}: ${JSON.stringify(job.error)}`).toBe(
        'completed',
      );
      expect(job.trackId).not.toBeNull();
      const trackId = job.trackId!.toString();

      const trackRes = await agent.get(`/api/v1/tracks/${trackId}`);
      expect(trackRes.status).toBe(200);
      const track = trackRes.body.track as Record<string, unknown>;
      expect(track.preset).toBe(testCase.preset);
      expect(track.format).toBe(testCase.format);
      expect(track.sourceId).toBe(key);
      expect(track.hasCover).toBe(true);
      expect(track.bitrateKbps).not.toBeNull();
      expect(track.bitrateKbps as number).toBeGreaterThanOrEqual(testCase.minKbps);
      expect(track.bitrateKbps as number).toBeLessThanOrEqual(testCase.maxKbps);

      const doc = await TrackModel.findById(trackId).exec();
      expect(doc).not.toBeNull();
      const filePath = path.join(ctx.config.storageDir, 'tracks', doc!.localFile!);
      const probe = ffprobeJson(filePath);
      const audioStream = probe.streams.find((stream) => stream.codec_type === 'audio');
      expect(audioStream?.codec_name).toBe(testCase.codec);
    }

    expect(await fs.readdir(path.join(ctx.config.storageDir, 'tmp'))).toEqual([]);
  }, 60_000);

  it('cleans up temp files and commits nothing on download or metadata failure', async () => {
    await fake.setVideos({
      faildl: {
        mode: 'fail-download',
        title: 'Broken Download',
        thumbnail: fake.coverUrl,
      },
      failmeta: {
        mode: 'fail-metadata',
        title: 'Broken Metadata',
        thumbnail: fake.coverUrl,
      },
    });

    for (const key of ['faildl', 'failmeta']) {
      const jobId = await startImport(
        `https://www.youtube.com/watch?v=${key}`,
        'mp3_128',
      );
      const job = await waitForJobStatus(jobId, ['failed', 'completed']);
      expect(job.status).toBe('failed');
      expect(job.stage).toBe('failed');
      expect(job.error?.code).toBe('YT_DLP_FAILED');
      expect(job.trackId).toBeNull();
      await expect(
        fs.access(path.join(ctx.config.storageDir, 'tmp', jobId)),
      ).rejects.toThrow();
    }

    expect(await TrackModel.countDocuments()).toBe(0);
    expect(await fs.readdir(path.join(ctx.config.storageDir, 'tmp'))).toEqual([]);
    expect(await fs.readdir(path.join(ctx.config.storageDir, 'tracks'))).toEqual([]);
    expect(await fs.readdir(path.join(ctx.config.storageDir, 'covers'))).toEqual([]);
  });

  it('fails cleanly when the cover cannot be downloaded', async () => {
    const missingCoverUrl = fake.coverUrl.replace('/cover.png', '/missing.png');
    await fake.setVideos({
      nocover: {
        mode: 'normal',
        title: 'Missing Cover',
        thumbnail: missingCoverUrl,
      },
    });
    const jobId = await startImport(
      'https://www.youtube.com/watch?v=nocover',
      'mp3_128',
    );
    const job = await waitForJobStatus(jobId, ['failed', 'completed']);
    expect(job.status).toBe('failed');
    expect(job.error?.code).toBe('COVER_FAILED');
    expect(await TrackModel.countDocuments()).toBe(0);
    expect(await fs.readdir(path.join(ctx.config.storageDir, 'tmp'))).toEqual([]);
    expect(await fs.readdir(path.join(ctx.config.storageDir, 'tracks'))).toEqual([]);
    expect(await fs.readdir(path.join(ctx.config.storageDir, 'covers'))).toEqual([]);
  });

  it('rejects thumbnail URLs outside the allowed image hosts before fetching', async () => {
    await fake.setVideos({
      badcover: {
        mode: 'normal',
        title: 'Untrusted Cover',
        thumbnail: 'https://169.254.169.254/latest/meta-data/',
      },
    });
    const jobId = await startImport(
      'https://www.youtube.com/watch?v=badcover',
      'mp3_128',
    );
    const job = await waitForJobStatus(jobId, ['failed', 'completed']);
    expect(job.status).toBe('failed');
    expect(job.error?.code).toBe('COVER_FAILED');
    expect(job.error?.message).toBe('Cover URL host is not allowed');
    expect(await TrackModel.countDocuments()).toBe(0);
    expect(await fs.readdir(path.join(ctx.config.storageDir, 'covers'))).toEqual([]);
  });

  it('skips the cover when metadata has no thumbnail', async () => {
    await fake.setVideos({
      plaincover: {
        mode: 'normal',
        title: 'No Art',
        thumbnail: null,
      },
    });
    const jobId = await startImport(
      'https://www.youtube.com/watch?v=plaincover',
      'mp3_128',
    );
    const job = await waitForJobStatus(jobId, ['completed', 'failed']);
    expect(job.status).toBe('completed');
    const trackId = job.trackId!.toString();
    const trackRes = await agent.get(`/api/v1/tracks/${trackId}`);
    expect(trackRes.status).toBe(200);
    expect(trackRes.body.track.hasCover).toBe(false);
    const doc = await TrackModel.findById(trackId).exec();
    expect(doc!.localCoverFile).toBeNull();
    expect(doc!.coverMime).toBeNull();
    expect(await fs.readdir(path.join(ctx.config.storageDir, 'covers'))).toEqual([]);
    expect(await fs.readdir(path.join(ctx.config.storageDir, 'tmp'))).toEqual([]);
  });

  it('rejects copy when the source codec does not fit the source container', async () => {
    await fake.setVideos({
      badcopy: {
        mode: 'normal',
        title: 'Bad Copy',
        ext: 'webm',
        audioFixture: fake.audioFixturePath,
        thumbnail: fake.coverUrl,
      },
    });
    const jobId = await startImport(
      'https://www.youtube.com/watch?v=badcopy',
      'copy',
    );
    const job = await waitForJobStatus(jobId, ['failed', 'completed']);
    expect(job.status).toBe('failed');
    expect(job.error?.code).toBe('INCOMPATIBLE_COPY');
    expect(await TrackModel.countDocuments()).toBe(0);
    expect(await fs.readdir(path.join(ctx.config.storageDir, 'tmp'))).toEqual([]);
    expect(await fs.readdir(path.join(ctx.config.storageDir, 'tracks'))).toEqual([]);
    expect(await fs.readdir(path.join(ctx.config.storageDir, 'covers'))).toEqual([]);
  });

  it('lists jobs with status filtering and returns clean 404/400 envelopes', async () => {
    const failed = await JobModel.create({
      type: 'import_url',
      status: 'failed',
      stage: 'failed',
      progress: 42,
      error: { code: 'YT_DLP_FAILED', message: 'fake failure' },
      payload: { url: 'https://www.youtube.com/watch?v=x', preset: 'mp3_128' },
      finishedAt: new Date(),
    });
    await delay(10);
    const queued = await JobModel.create({
      type: 'import_url',
      status: 'queued',
      stage: 'queued',
      progress: 0,
      payload: { url: 'https://www.youtube.com/watch?v=y', preset: 'mp3_128' },
    });

    const allRes = await agent.get('/api/v1/jobs');
    expect(allRes.status).toBe(200);
    expect(allRes.body.items).toHaveLength(2);
    expect(allRes.body.items.map((item: { id: string }) => item.id)).toEqual([
      queued._id.toString(),
      failed._id.toString(),
    ]);
    expect(allRes.body.items[1]).toMatchObject({
      id: failed._id.toString(),
      status: 'failed',
      progress: 42,
      error: { code: 'YT_DLP_FAILED', message: 'fake failure' },
    });
    expect(allRes.body.items[1]).not.toHaveProperty('payload');
    expect(allRes.body.items[1]).not.toHaveProperty('_id');

    const failedRes = await agent.get('/api/v1/jobs?status=failed');
    expect(failedRes.status).toBe(200);
    expect(failedRes.body.items).toHaveLength(1);
    expect(failedRes.body.items[0].id).toBe(failed._id.toString());

    const badStatus = await agent.get('/api/v1/jobs?status=bogus');
    expect(badStatus.status).toBe(400);
    expect(badStatus.body.error.code).toBe('VALIDATION_ERROR');

    const missing = await agent.get(`/api/v1/jobs/${MISSING_ID}`);
    expect(missing.status).toBe(404);
    expect(missing.body).toEqual({
      error: { code: 'JOB_NOT_FOUND', message: 'Job not found' },
    });
    const missingEvents = await agent.get(`/api/v1/jobs/${MISSING_ID}/events`);
    expect(missingEvents.status).toBe(404);
    expect(missingEvents.body.error.code).toBe('JOB_NOT_FOUND');

    const invalidId = await agent.get('/api/v1/jobs/not-an-id');
    expect(invalidId.status).toBe(400);
    expect(invalidId.body.error.code).toBe('VALIDATION_ERROR');
  });
});
