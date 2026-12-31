import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import { Types } from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { TrackModel } from '../src/models/Track.js';
import { uploadFileToGridFS } from '../src/services/storage/gridfs.js';
import { authenticateTestAgent } from './helpers/authAgent.js';
import { createFakeMediaEnv, type FakeMediaEnv } from './helpers/fakeYtDlp.js';
import { createTrackFixture } from './helpers/trackFixtures.js';
import { createTestContext, type TestContext } from './helpers/testContext.js';

const PASSWORD = 'correct-horse-battery-staple';
const AUDIO_BYTES = Buffer.from('local-audio-usage-bytes');
const COVER_BYTES = Buffer.from('local-cover-usage');
const GRIDFS_BYTES = Buffer.from('gridfs-audio-usage-payload-bytes');

let ctx: TestContext;
let fake: FakeMediaEnv;
let agent: ReturnType<typeof request.agent>;

async function clearDir(dir: string): Promise<void> {
  await fs.mkdir(dir, { recursive: true });
  const entries = await fs.readdir(dir);
  await Promise.all(
    entries
      .filter((entry) => !entry.startsWith('.'))
      .map((entry) => fs.rm(path.join(dir, entry), { recursive: true, force: true })),
  );
}

function sha256(bytes: Buffer): string {
  return crypto.createHash('sha256').update(bytes).digest('hex');
}

beforeAll(async () => {
  fake = await createFakeMediaEnv();
  ctx = await createTestContext(
    {
      STARTER_PASSWORD: PASSWORD,
      YT_DLP_BIN: fake.scriptPath,
      YT_DLP_TIMEOUT_MS: '1500',
    },
    { settingsUpdateRateLimits: { windowMs: 60_000, max: 100 } },
  );
  const auth = await authenticateTestAgent(ctx);
  agent = auth.agent;
});

afterAll(async () => {
  await ctx.close();
  await fake.close();
});

beforeEach(async () => {
  await TrackModel.deleteMany({});
  for (const subdir of ['tracks', 'covers', 'tmp']) {
    await clearDir(path.join(ctx.config.storageDir, subdir));
  }
  // Clear GridFS collections to avoid leaking between tests.
  const mongoose = await import('mongoose');
  const database = mongoose.connection.db;
  if (database) {
    for (const name of ['audio.files', 'audio.chunks', 'covers.files', 'covers.chunks']) {
      await database.collection(name).deleteMany({});
    }
  }
});

describe('settings status and actions', () => {
  it('requires authentication', async () => {
    const anonymous = request(ctx.app);
    const responses = await Promise.all([
      anonymous.get('/api/v1/settings/status'),
      anonymous.post('/api/v1/settings/yt-dlp/update'),
    ]);
    for (const res of responses) {
      expect(res.status).toBe(401);
    }
  });

  it('reports yt-dlp version and storage usage summary', async () => {
    await fake.setYtDlp({ version: '2026.12.01' });

    const trackId = new Types.ObjectId();
    const localFile = `${trackId.toString()}.mp3`;
    const localCoverFile = `${trackId.toString()}.webp`;
    await fs.writeFile(path.join(ctx.config.storageDir, 'tracks', localFile), AUDIO_BYTES);
    await fs.writeFile(path.join(ctx.config.storageDir, 'covers', localCoverFile), COVER_BYTES);
    await createTrackFixture({
      _id: trackId,
      localFile,
      localCoverFile,
      sizeBytes: AUDIO_BYTES.length,
      sha256: sha256(AUDIO_BYTES),
      storageState: 'local_only',
    });

    const tempGridPath = path.join(ctx.config.storageDir, 'tmp', 'grid-upload.bin');
    await fs.writeFile(tempGridPath, GRIDFS_BYTES);
    const gridfsAudioId = await uploadFileToGridFS('audio', tempGridPath, {
      filename: 'grid-upload.bin',
      metadata: {
        trackId: new Types.ObjectId().toString(),
        sha256: sha256(GRIDFS_BYTES),
        size: GRIDFS_BYTES.length,
        kind: 'audio',
      },
    });
    await fs.rm(tempGridPath, { force: true });
    await createTrackFixture({
      gridfsAudioId,
      localFile: null,
      localCoverFile: null,
      sizeBytes: GRIDFS_BYTES.length,
      sha256: sha256(GRIDFS_BYTES),
      storageState: 'db_only',
    });

    const res = await agent.get('/api/v1/settings/status');
    expect(res.status).toBe(200);
    expect(res.body.ytDlp).toMatchObject({
      available: true,
      version: '2026.12.01',
      error: null,
    });
    expect(typeof res.body.ytDlp.checkedAt).toBe('string');
    expect(res.body.storage.local).toEqual({
      audioBytes: AUDIO_BYTES.length,
      coverBytes: COVER_BYTES.length,
      totalBytes: AUDIO_BYTES.length + COVER_BYTES.length,
      audioFiles: 1,
      coverFiles: 1,
    });
    expect(res.body.storage.gridfs).toEqual({
      audioBytes: GRIDFS_BYTES.length,
      coverBytes: 0,
      totalBytes: GRIDFS_BYTES.length,
      audioFiles: 1,
      coverFiles: 0,
    });
    expect(res.body.storage.tracks).toEqual({
      total: 2,
      byState: { local_only: 1, synced: 0, db_only: 1 },
    });
  });

  it('reports when yt-dlp does not provide a version', async () => {
    await fake.setYtDlp({ version: '' });
    const res = await agent.get('/api/v1/settings/status');
    expect(res.status).toBe(200);
    expect(res.body.ytDlp).toMatchObject({
      available: false,
      version: null,
      error: 'yt-dlp did not report a version',
    });
  });

  it('runs yt-dlp -U, returns output, and refreshes the version', async () => {
    await fake.setYtDlp({
      version: '2026.12.01',
      update: {
        mode: 'normal',
        output: 'Updating yt-dlp...\\nUpdated to 2026.12.02',
        versionAfter: '2026.12.02',
      },
    });

    const res = await agent.post('/api/v1/settings/yt-dlp/update').send();
    expect(res.status).toBe(200);
    expect(res.body).toMatchObject({
      success: true,
      exitCode: 0,
      version: '2026.12.02',
      available: true,
    });
    expect(res.body.output).toContain('Updated to 2026.12.02');

    const log = await fake.readLog();
    expect(log.some((args) => args.includes('-U'))).toBe(true);

    const status = await agent.get('/api/v1/settings/status');
    expect(status.body.ytDlp.version).toBe('2026.12.02');
  });

  it('returns the failing update output without throwing', async () => {
    await fake.setYtDlp({
      version: '2026.12.01',
      update: { mode: 'fail', output: 'ERROR: permission denied' },
    });
    const res = await agent.post('/api/v1/settings/yt-dlp/update').send();
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(false);
    expect(res.body.exitCode).not.toBe(0);
    expect(res.body.output).toContain('ERROR: permission denied');
  });

  it('times out a hanging yt-dlp update', async () => {
    await fake.setYtDlp({
      version: '2026.12.01',
      update: { mode: 'hang' },
    });
    const res = await agent.post('/api/v1/settings/yt-dlp/update').send();
    expect(res.status).toBe(504);
    expect(res.body.error.code).toBe('YT_DLP_UPDATE_TIMEOUT');
  });

  it('coalesces concurrent update requests into a single yt-dlp run', async () => {
    await fake.setYtDlp({
      version: '2026.12.01',
      update: { mode: 'hang' },
    });
    const before = (await fake.readLog()).filter((args) => args.includes('-U')).length;
    const [first, second] = await Promise.all([
      agent.post('/api/v1/settings/yt-dlp/update').send(),
      agent.post('/api/v1/settings/yt-dlp/update').send(),
    ]);
    expect(first.status).toBe(504);
    expect(second.status).toBe(504);
    const after = (await fake.readLog()).filter((args) => args.includes('-U')).length;
    expect(after - before).toBe(1);
  });
});
