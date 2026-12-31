import fs from 'node:fs/promises';
import path from 'node:path';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { JobModel, type JobDoc } from '../src/models/Job.js';
import { PlaylistModel } from '../src/models/Playlist.js';
import { TrackModel } from '../src/models/Track.js';
import { authenticateTestAgent } from './helpers/authAgent.js';
import { createFakeMediaEnv, type FakeMediaEnv } from './helpers/fakeYtDlp.js';
import { createTestContext, type TestContext } from './helpers/testContext.js';

const PASSWORD = 'correct-horse-battery-staple';
const PLAYLIST_URL = 'https://www.youtube.com/playlist?list=PL_test_list';

let ctx: TestContext;
let fake: FakeMediaEnv;
let agent: ReturnType<typeof request.agent>;

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitFor<T>(
  check: () => Promise<T | null | undefined | false>,
  timeoutMs = 15_000,
  intervalMs = 25,
): Promise<T> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    const value = await check();
    if (value) return value;
    await delay(intervalMs);
  }
  throw new Error('Timed out waiting for condition');
}

async function waitForJob(jobId: string): Promise<JobDoc> {
  return waitFor(async () => {
    const job = await JobModel.findById(jobId).exec();
    return job && ['completed', 'failed', 'cancelled'].includes(job.status)
      ? job
      : null;
  });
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

beforeAll(async () => {
  fake = await createFakeMediaEnv();
  ctx = await createTestContext({
    STARTER_PASSWORD: PASSWORD,
    YT_DLP_BIN: fake.scriptPath,
    YT_DLP_TIMEOUT_MS: '500',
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
    PlaylistModel.deleteMany({}),
    JobModel.deleteMany({}),
  ]);
  for (const subdir of ['tracks', 'covers', 'tmp']) {
    await clearDir(path.join(ctx.config.storageDir, subdir));
  }
  await fake.resetLog();
  await fake.setVideos({});
  await fake.setPlaylists({});
});

describe('playlist import', () => {
  it('requires auth and validates URL, preset, and name', async () => {
    const anonymous = await request(ctx.app)
      .post('/api/v1/playlists/import')
      .send({ url: PLAYLIST_URL, preset: 'mp3_128' });
    expect(anonymous.status).toBe(401);

    for (const body of [
      { url: 'https://example.com/playlist?list=x', preset: 'mp3_128' },
      { url: PLAYLIST_URL, preset: 'nope' },
      { url: PLAYLIST_URL, preset: 'mp3_128', name: '' },
      { url: PLAYLIST_URL, preset: 'mp3_128', unexpected: true },
    ]) {
      const res = await agent.post('/api/v1/playlists/import').send(body);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    }
    expect(await fake.readLog()).toEqual([]);
  });

  it('imports playlist entries sequentially through child jobs and reports failures', async () => {
    await fake.setPlaylists({
      PL_test_list: {
        title: 'Fake Playlist Title',
        entries: [
          { id: 'vidOk1', title: 'First Song' },
          { id: 'vidFail', title: 'Broken Song' },
          { id: 'vidOk2', title: 'Second Song' },
          { title: 'No Link' },
        ],
      },
    });
    await fake.setVideos({
      vidOk1: { title: 'First Song', artist: 'Artist A', album: 'Album A' },
      vidFail: { mode: 'fail-metadata' },
      vidOk2: { title: 'Second Song', artist: 'Artist B', album: 'Album B' },
    });

    const res = await agent.post('/api/v1/playlists/import').send({
      url: PLAYLIST_URL,
      preset: 'mp3_128',
      name: 'My Imported Mix',
    });
    expect(res.status).toBe(202);
    expect(Object.keys(res.body)).toEqual(['jobId']);
    const job = await waitForJob(res.body.jobId as string);
    expect(job.type).toBe('import_playlist');
    expect(job.status).toBe('completed');
    expect(job.error).toBeNull();

    const result = job.result as {
      playlistId: string;
      playlistTitle: string;
      sourceUrl: string;
      total: number;
      imported: number;
      failed: number;
      skipped: number;
      entries: Array<Record<string, unknown>>;
    };
    expect(result.playlistTitle).toBe('My Imported Mix');
    expect(result.sourceUrl).toBe(PLAYLIST_URL);
    expect(result.total).toBe(4);
    expect(result.imported).toBe(2);
    expect(result.failed).toBe(1);
    expect(result.skipped).toBe(1);
    expect(result.entries.map((entry) => entry.status)).toEqual([
      'imported',
      'failed',
      'imported',
      'skipped',
    ]);
    expect(result.entries[1]!.error).toContain('yt-dlp');
    expect(result.entries[3]!.error).toBe('Unsupported or missing entry URL');

    const playlistId = result.playlistId;
    expect(playlistId).toMatch(/^[0-9a-f]{24}$/);
    const detail = await agent.get(`/api/v1/playlists/${playlistId}`);
    expect(detail.status).toBe(200);
    expect(detail.body.playlist).toMatchObject({
      id: playlistId,
      name: 'My Imported Mix',
      trackCount: 2,
    });
    const importedTrackIds = [result.entries[0]!.trackId, result.entries[2]!.trackId];
    expect(detail.body.playlist.trackIds).toEqual(importedTrackIds);
    expect(detail.body.tracks.map((track: { title: string }) => track.title)).toEqual([
      'First Song',
      'Second Song',
    ]);

    const childJobs = await JobModel.find({ type: 'import_url' }).sort({ createdAt: 1 }).exec();
    expect(childJobs).toHaveLength(3);
    expect(childJobs.map((child) => child.status)).toEqual([
      'completed',
      'failed',
      'completed',
    ]);
    expect(childJobs.every((child) => child._id.toString() !== job._id.toString())).toBe(true);

    const log = await fake.readLog();
    const listing = log.find((args) => args.includes('--flat-playlist'));
    expect(listing).toBeDefined();
    expect(listing).toEqual(expect.arrayContaining(['--flat-playlist', '--dump-single-json']));
    expect(listing).toContain(PLAYLIST_URL);
    // One playlist listing plus metadata/download invocations for each resolved entry.
    expect(log).toHaveLength(6);
  });

  it('uses the playlist title when no custom name is provided', async () => {
    await fake.setPlaylists({
      PL_test_list: {
        title: 'Provider Playlist Name',
        entries: ['vidSolo'],
      },
    });
    await fake.setVideos({
      vidSolo: { title: 'Solo Song', artist: 'Solo Artist', album: '' },
    });
    const res = await agent
      .post('/api/v1/playlists/import')
      .send({ url: PLAYLIST_URL, preset: 'mp3_128' });
    expect(res.status).toBe(202);
    const job = await waitForJob(res.body.jobId as string);
    expect(job.status).toBe('completed');
    expect((job.result as { playlistTitle: string }).playlistTitle).toBe(
      'Provider Playlist Name',
    );
  });

  it('previews playlist entries and times out a hanging listing', async () => {
    await fake.setPlaylists({
      PL_test_list: {
        title: 'Preview Mix',
        entries: [{ id: 'vidPreview1', title: 'Preview Song' }],
      },
    });
    const preview = await agent
      .post('/api/v1/playlists/import/preview')
      .send({ url: PLAYLIST_URL });
    expect(preview.status).toBe(200);
    expect(preview.body.title).toBe('Preview Mix');
    expect(preview.body.entries).toEqual([
      expect.objectContaining({
        index: 0,
        title: 'Preview Song',
        sourceId: 'vidPreview1',
      }),
    ]);

    await fake.setPlaylists({ PL_test_list: { mode: 'hang' } });
    const startedAt = Date.now();
    const timeout = await agent
      .post('/api/v1/playlists/import/preview')
      .send({ url: PLAYLIST_URL });
    expect(timeout.status).toBe(504);
    expect(timeout.body.error.code).toBe('YT_DLP_TIMEOUT');
    expect(Date.now() - startedAt).toBeLessThan(5_000);
  });

  it('fails cleanly for empty playlists and yt-dlp listing errors', async () => {
    await fake.setPlaylists({ PL_test_list: { mode: 'empty' } });
    const emptyRes = await agent
      .post('/api/v1/playlists/import')
      .send({ url: PLAYLIST_URL, preset: 'mp3_128' });
    expect(emptyRes.status).toBe(202);
    const emptyJob = await waitForJob(emptyRes.body.jobId as string);
    expect(emptyJob.status).toBe('failed');
    expect(emptyJob.error?.code).toBe('PLAYLIST_EMPTY');

    await fake.setPlaylists({ PL_test_list: { mode: 'fail' } });
    const failRes = await agent
      .post('/api/v1/playlists/import')
      .send({ url: PLAYLIST_URL, preset: 'mp3_128' });
    const failJob = await waitForJob(failRes.body.jobId as string);
    expect(failJob.status).toBe('failed');
    expect(failJob.error?.code).toBe('YT_DLP_FAILED');

    await fake.setPlaylists({ PL_test_list: { mode: 'invalid' } });
    const invalidRes = await agent
      .post('/api/v1/playlists/import')
      .send({ url: PLAYLIST_URL, preset: 'mp3_128' });
    const invalidJob = await waitForJob(invalidRes.body.jobId as string);
    expect(invalidJob.status).toBe('failed');
    expect(invalidJob.error?.code).toBe('YT_DLP_FAILED');
  });
});
