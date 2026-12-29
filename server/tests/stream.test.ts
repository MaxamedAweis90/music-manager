import fs from 'node:fs/promises';
import path from 'node:path';
import { Types } from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { TrackModel, type TrackDoc } from '../src/models/Track.js';
import { authenticateTestAgent } from './helpers/authAgent.js';
import { createTrackFixture, type TrackFixtureOverrides } from './helpers/trackFixtures.js';
import { createTestContext, type TestContext } from './helpers/testContext.js';

const PASSWORD = 'correct-horse-battery-staple';
const MISSING_ID = '64b7f0c2a1b2c3d4e5f60000';
const AUDIO_BYTES = Buffer.from(
  Array.from({ length: 1000 }, (_, index) => index % 251),
);
const COVER_BYTES = Buffer.from('RIFF-fake-webp-cover-bytes');

let ctx: TestContext;
let agent: ReturnType<typeof request.agent>;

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

async function tracksPath(fileName: string): Promise<string> {
  const filePath = path.join(ctx.config.storageDir, 'tracks', fileName);
  await fs.writeFile(filePath, AUDIO_BYTES);
  return filePath;
}

async function coversPath(fileName: string): Promise<string> {
  const filePath = path.join(ctx.config.storageDir, 'covers', fileName);
  await fs.writeFile(filePath, COVER_BYTES);
  return filePath;
}

async function createAudioTrack(
  overrides: TrackFixtureOverrides = {},
  writeFile = true,
): Promise<TrackDoc> {
  const id = overrides._id ?? new Types.ObjectId();
  const localFile = overrides.localFile ?? `${id.toString()}.mp3`;
  if (writeFile && typeof localFile === 'string' && !localFile.includes('..')) {
    await tracksPath(localFile);
  }
  return createTrackFixture({
    _id: id,
    localFile,
    sizeBytes: AUDIO_BYTES.length,
    ...overrides,
  });
}

async function createCoverTrack(
  overrides: TrackFixtureOverrides = {},
  writeFile = true,
): Promise<TrackDoc> {
  const id = overrides._id ?? new Types.ObjectId();
  const localCoverFile = overrides.localCoverFile ?? `${id.toString()}.webp`;
  if (writeFile && typeof localCoverFile === 'string' && !localCoverFile.includes('..')) {
    await coversPath(localCoverFile);
  }
  return createTrackFixture({
    _id: id,
    localCoverFile,
    coverMime: 'image/webp',
    ...overrides,
  });
}

async function clearDir(dir: string): Promise<void> {
  const entries = await fs.readdir(dir);
  await Promise.all(
    entries
      .filter((entry) => !entry.startsWith('.'))
      .map((entry) => fs.rm(path.join(dir, entry), { recursive: true, force: true })),
  );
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
  await TrackModel.deleteMany({});
  await clearDir(path.join(ctx.config.storageDir, 'tracks'));
  await clearDir(path.join(ctx.config.storageDir, 'covers'));
});

describe('stream and cover authentication', () => {
  it('rejects anonymous access', async () => {
    const id = new Types.ObjectId().toString();
    const anonymous = request(ctx.app);
    const getResponses = await Promise.all([
      anonymous.get(`/api/v1/tracks/${id}/stream`),
      anonymous.get(`/api/v1/tracks/${id}/cover`),
    ]);
    for (const res of getResponses) {
      expect(res.status).toBe(401);
      expect(res.body).toEqual({
        error: { code: 'UNAUTHENTICATED', message: 'Authentication required' },
      });
    }

    const headResponses = await Promise.all([
      anonymous.head(`/api/v1/tracks/${id}/stream`),
      anonymous.head(`/api/v1/tracks/${id}/cover`),
    ]);
    for (const res of headResponses) {
      expect(res.status).toBe(401);
      expect(res.text ?? '').toBe('');
    }
  });
});

describe('GET /api/v1/tracks/:id/stream', () => {
  it('returns the full file with 200 and audio headers when no Range is sent', async () => {
    const track = await createAudioTrack();
    const res = await binaryRequest(`/api/v1/tracks/${track._id.toString()}/stream`);

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('audio/mpeg');
    expect(res.headers['content-length']).toBe(String(AUDIO_BYTES.length));
    expect(res.headers['accept-ranges']).toBe('bytes');
    expect(res.headers['content-range']).toBeUndefined();
    expect(res.body).toEqual(AUDIO_BYTES);
  });

  it('serves exact bytes for start-end, open-ended, suffix, clamped, and single-byte ranges', async () => {
    const track = await createAudioTrack();
    const url = `/api/v1/tracks/${track._id.toString()}/stream`;
    const cases = [
      {
        range: 'bytes=100-199',
        start: 100,
        end: 199,
        contentRange: 'bytes 100-199/1000',
      },
      {
        range: 'bytes=900-',
        start: 900,
        end: 999,
        contentRange: 'bytes 900-999/1000',
      },
      {
        range: 'bytes=-50',
        start: 950,
        end: 999,
        contentRange: 'bytes 950-999/1000',
      },
      {
        range: 'bytes=950-5000',
        start: 950,
        end: 999,
        contentRange: 'bytes 950-999/1000',
      },
      {
        range: 'bytes=0-0',
        start: 0,
        end: 0,
        contentRange: 'bytes 0-0/1000',
      },
    ];

    for (const testCase of cases) {
      const res = await binaryRequest(url, {
        headers: { Range: testCase.range },
      });
      const expected = AUDIO_BYTES.subarray(testCase.start, testCase.end + 1);
      expect(res.status, testCase.range).toBe(206);
      expect(res.headers['content-type'], testCase.range).toBe('audio/mpeg');
      expect(res.headers['accept-ranges'], testCase.range).toBe('bytes');
      expect(res.headers['content-range'], testCase.range).toBe(
        testCase.contentRange,
      );
      expect(res.headers['content-length'], testCase.range).toBe(
        String(expected.length),
      );
      expect(res.body, testCase.range).toEqual(expected);
    }
  });

  it('serves audio/ogg for opus tracks', async () => {
    const track = await createAudioTrack({
      format: 'opus',
      preset: 'opus_96',
      localFile: 'fixture.opus',
    });
    const res = await binaryRequest(
      `/api/v1/tracks/${track._id.toString()}/stream`,
    );
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('audio/ogg');
  });

  it.each([
    ['bytes=1000-', 'out-of-bounds'],
    ['bytes=1000-1005', 'out-of-bounds'],
    ['bytes=500-400', 'invalid'],
    ['bytes=0-10,20-30', 'multi'],
    ['bytes=abc', 'malformed'],
  ])('returns 416 for %s', async (range) => {
    const track = await createAudioTrack();
    const res = await agent
      .get(`/api/v1/tracks/${track._id.toString()}/stream`)
      .set('Range', range);

    expect(res.status).toBe(416);
    expect(res.headers['accept-ranges']).toBe('bytes');
    expect(res.headers['content-range']).toBe('bytes */1000');
    expect(res.body).toEqual({
      error: {
        code: 'RANGE_NOT_SATISFIABLE',
        message: expect.any(String),
      },
    });
  });

  it('supports HEAD with and without Range and sends no body', async () => {
    const track = await createAudioTrack();
    const url = `/api/v1/tracks/${track._id.toString()}/stream`;

    const full = await binaryRequest(url, { method: 'head' });
    expect(full.status).toBe(200);
    expect(full.headers['content-type']).toBe('audio/mpeg');
    expect(full.headers['content-length']).toBe('1000');
    expect(full.headers['accept-ranges']).toBe('bytes');
    expect(full.headers['content-range']).toBeUndefined();
    expect(full.body?.length ?? 0).toBe(0);

    const partial = await binaryRequest(url, {
      method: 'head',
      headers: { Range: 'bytes=10-19' },
    });
    expect(partial.status).toBe(206);
    expect(partial.headers['content-range']).toBe('bytes 10-19/1000');
    expect(partial.headers['content-length']).toBe('10');
    expect(partial.body?.length ?? 0).toBe(0);
  });

  it('returns clean 404s for missing metadata, missing files, and traversal attempts', async () => {
    const unknown = await agent.get(`/api/v1/tracks/${MISSING_ID}/stream`);
    expect(unknown.status).toBe(404);
    expect(unknown.body.error.code).toBe('TRACK_NOT_FOUND');

    const invalid = await agent.get('/api/v1/tracks/not-an-id/stream');
    expect(invalid.status).toBe(400);
    expect(invalid.body.error.code).toBe('VALIDATION_ERROR');

    const noLocalFile = await createAudioTrack({ localFile: null }, false);
    const noLocalRes = await agent.get(
      `/api/v1/tracks/${noLocalFile._id.toString()}/stream`,
    );
    expect(noLocalRes.status).toBe(404);
    expect(noLocalRes.body).toEqual({
      error: { code: 'TRACK_AUDIO_NOT_FOUND', message: 'Audio file not found' },
    });

    const missingFile = await createAudioTrack({ localFile: 'ghost.mp3' }, false);
    const missingRes = await agent.get(
      `/api/v1/tracks/${missingFile._id.toString()}/stream`,
    );
    expect(missingRes.status).toBe(404);
    expect(missingRes.body.error.code).toBe('TRACK_AUDIO_NOT_FOUND');

    const traversal = await createAudioTrack(
      { localFile: '../outside.mp3' },
      false,
    );
    const traversalRes = await agent.get(
      `/api/v1/tracks/${traversal._id.toString()}/stream`,
    );
    expect(traversalRes.status).toBe(404);
    expect(traversalRes.body.error.code).toBe('TRACK_AUDIO_NOT_FOUND');
  });
});

describe('GET /api/v1/tracks/:id/cover', () => {
  it('serves the WebP cover with caching headers and supports conditional GET', async () => {
    const track = await createCoverTrack();
    const url = `/api/v1/tracks/${track._id.toString()}/cover`;

    const res = await binaryRequest(url);
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('image/webp');
    expect(res.headers['content-length']).toBe(String(COVER_BYTES.length));
    expect(res.headers['cache-control']).toBe('private, max-age=86400');
    expect(res.headers['etag']).toMatch(/^".+"$/);
    expect(res.headers['last-modified']).toBeTruthy();
    expect(res.body).toEqual(COVER_BYTES);

    const etag = res.headers['etag'] as string;
    const conditional = await agent.get(url).set('If-None-Match', etag);
    expect(conditional.status).toBe(304);
    expect(conditional.headers['etag']).toBe(etag);
    expect(conditional.headers['cache-control']).toBe('private, max-age=86400');
    expect(conditional.text).toBe('');
  });

  it('supports HEAD for covers with headers but no body', async () => {
    const track = await createCoverTrack();
    const res = await binaryRequest(
      `/api/v1/tracks/${track._id.toString()}/cover`,
      { method: 'head' },
    );
    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toBe('image/webp');
    expect(res.headers['content-length']).toBe(String(COVER_BYTES.length));
    expect(res.headers['cache-control']).toBe('private, max-age=86400');
    expect(res.headers['etag']).toBeTruthy();
    expect(res.body?.length ?? 0).toBe(0);
  });

  it('returns clean 404s for missing cover metadata, files, and traversal attempts', async () => {
    const unknown = await agent.get(`/api/v1/tracks/${MISSING_ID}/cover`);
    expect(unknown.status).toBe(404);
    expect(unknown.body.error.code).toBe('TRACK_NOT_FOUND');

    const noCover = await createCoverTrack({ localCoverFile: null }, false);
    const noCoverRes = await agent.get(
      `/api/v1/tracks/${noCover._id.toString()}/cover`,
    );
    expect(noCoverRes.status).toBe(404);
    expect(noCoverRes.body).toEqual({
      error: { code: 'TRACK_COVER_NOT_FOUND', message: 'Cover image not found' },
    });

    const missingFile = await createCoverTrack(
      { localCoverFile: 'ghost.webp' },
      false,
    );
    const missingRes = await agent.get(
      `/api/v1/tracks/${missingFile._id.toString()}/cover`,
    );
    expect(missingRes.status).toBe(404);
    expect(missingRes.body.error.code).toBe('TRACK_COVER_NOT_FOUND');

    const traversal = await createCoverTrack(
      { localCoverFile: '../outside.webp' },
      false,
    );
    const traversalRes = await agent.get(
      `/api/v1/tracks/${traversal._id.toString()}/cover`,
    );
    expect(traversalRes.status).toBe(404);
    expect(traversalRes.body.error.code).toBe('TRACK_COVER_NOT_FOUND');
  });
});
