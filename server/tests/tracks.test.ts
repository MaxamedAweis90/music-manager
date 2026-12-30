import fs from 'node:fs/promises';
import path from 'node:path';
import { Types } from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { TrackModel, type TrackStorageState } from '../src/models/Track.js';
import { authenticateTestAgent } from './helpers/authAgent.js';
import { buildTrackFixture, createTrackFixture } from './helpers/trackFixtures.js';
import { createTestContext, type TestContext } from './helpers/testContext.js';

const PASSWORD = 'correct-horse-battery-staple';
const MISSING_ID = '64b7f0c2a1b2c3d4e5f60000';

let ctx: TestContext;
let agent: ReturnType<typeof request.agent>;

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
});

const iso = (value: string): Date => new Date(value);

describe('Track model', () => {
  it('registers explicit query and pagination indexes', async () => {
    await TrackModel.init();
    const indexes = await TrackModel.collection.indexes();
    expect(indexes).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ key: { createdAt: -1, _id: -1 } }),
        expect.objectContaining({ key: { storageState: 1 } }),
        expect.objectContaining({ key: { categoryIds: 1 } }),
        expect.objectContaining({ key: { sourceId: 1 } }),
        expect.objectContaining({ key: { sha256: 1 } }),
      ]),
    );
  });

  it('rejects an unknown storage state at the schema level', async () => {
    await expect(
      TrackModel.create({
        ...buildTrackFixture(),
        storageState: 'cloud_only' as TrackStorageState,
      }),
    ).rejects.toThrow(/storageState/);
    expect(await TrackModel.countDocuments()).toBe(0);
  });
});

describe('track route authentication', () => {
  it('rejects every track route without a session', async () => {
    const id = new Types.ObjectId().toString();
    const anonymous = request(ctx.app);

    const responses = await Promise.all([
      anonymous.get('/api/v1/tracks'),
      anonymous.get(`/api/v1/tracks/${id}`),
      anonymous.patch(`/api/v1/tracks/${id}`).send({ title: 'Nope' }),
      anonymous.delete(`/api/v1/tracks/${id}`),
    ]);

    for (const res of responses) {
      expect(res.status).toBe(401);
      expect(res.body).toEqual({
        error: { code: 'UNAUTHENTICATED', message: 'Authentication required' },
      });
    }
  });
});

describe('GET /api/v1/tracks/:id', () => {
  it('returns an explicit DTO without internal storage fields', async () => {
    const categoryId = new Types.ObjectId();
    const gridfsAudioId = new Types.ObjectId();
    const gridfsCoverId = new Types.ObjectId();
    const { _id: _ignoredId, ...fixtureFields } = buildTrackFixture({
      title: 'Midnight Signal',
      artist: 'The Waves',
      album: 'Night',
      durationSec: 213,
      format: 'opus',
      bitrateKbps: 96,
      sizeBytes: 2_560_000,
      sha256: 'b'.repeat(64),
      sourceUrl: 'https://youtu.be/dQw4w9WgXcQ',
      sourceId: 'dQw4w9WgXcQ',
      preset: 'opus_96',
      localFile: 'internal/audio-file.opus',
      gridfsAudioId,
      localCoverFile: 'internal/cover-file.webp',
      gridfsCoverId,
      coverMime: 'image/webp',
      storageState: 'synced',
      categoryIds: [categoryId],
    });
    const created = await TrackModel.create(fixtureFields);

    const res = await agent.get(`/api/v1/tracks/${created._id.toString()}`);

    expect(res.status).toBe(200);
    const track = res.body.track as Record<string, unknown>;
    expect(Object.keys(track).sort()).toEqual(
      [
        'album',
        'artist',
        'bitrateKbps',
        'categoryIds',
        'createdAt',
        'durationSec',
        'format',
        'hasCover',
        'id',
        'preset',
        'sha256',
        'sizeBytes',
        'sourceId',
        'sourceUrl',
        'storageState',
        'title',
        'updatedAt',
      ].sort(),
    );
    expect(track).toMatchObject({
      id: created._id.toString(),
      title: 'Midnight Signal',
      artist: 'The Waves',
      album: 'Night',
      durationSec: 213,
      format: 'opus',
      bitrateKbps: 96,
      sizeBytes: 2_560_000,
      sha256: 'b'.repeat(64),
      sourceUrl: 'https://youtu.be/dQw4w9WgXcQ',
      sourceId: 'dQw4w9WgXcQ',
      preset: 'opus_96',
      storageState: 'synced',
      categoryIds: [categoryId.toString()],
      hasCover: true,
    });
    expect(track.createdAt).toBe(created.createdAt.toISOString());
    expect(track.updatedAt).toBe(created.updatedAt.toISOString());

    for (const internal of [
      '_id',
      '__v',
      'localFile',
      'localCoverFile',
      'gridfsAudioId',
      'gridfsCoverId',
      'coverMime',
    ]) {
      expect(track).not.toHaveProperty(internal);
    }
    expect(res.text).not.toContain('internal/audio-file.opus');
    expect(res.text).not.toContain('internal/cover-file.webp');
    expect(res.text).not.toContain(gridfsAudioId.toString());
    expect(res.text).not.toContain(gridfsCoverId.toString());
  });

  it('reports hasCover false for a track without cover files', async () => {
    const fixture = await createTrackFixture({ title: 'No Cover' });
    const res = await agent.get(`/api/v1/tracks/${fixture._id.toString()}`);
    expect(res.status).toBe(200);
    expect(res.body.track.hasCover).toBe(false);
  });

  it('returns 404 for an unknown id and 400 for an invalid id', async () => {
    const missing = await agent.get(`/api/v1/tracks/${MISSING_ID}`);
    expect(missing.status).toBe(404);
    expect(missing.body).toEqual({
      error: { code: 'TRACK_NOT_FOUND', message: 'Track not found' },
    });

    const invalid = await agent.get('/api/v1/tracks/not-an-object-id');
    expect(invalid.status).toBe(400);
    expect(invalid.body.error.code).toBe('VALIDATION_ERROR');
    expect(invalid.body.error.details).toEqual(
      expect.arrayContaining([expect.objectContaining({ path: 'id' })]),
    );
  });
});

describe('GET /api/v1/tracks', () => {
  it('returns an empty page when there are no tracks', async () => {
    const res = await agent.get('/api/v1/tracks');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ items: [], nextCursor: null });
  });

  it('paginates with createdAt and _id tiebreak in both directions', async () => {
    const t1 = await createTrackFixture({
      _id: new Types.ObjectId('000000000000000000000003'),
      title: 'Newest',
      createdAt: iso('2026-01-01T00:00:03.000Z'),
    });
    const t2 = await createTrackFixture({
      _id: new Types.ObjectId('000000000000000000000002'),
      title: 'Tie Low Id',
      createdAt: iso('2026-01-01T00:00:02.000Z'),
    });
    const t3 = await createTrackFixture({
      _id: new Types.ObjectId('000000000000000000000005'),
      title: 'Tie High Id',
      createdAt: iso('2026-01-01T00:00:02.000Z'),
    });
    const t4 = await createTrackFixture({
      _id: new Types.ObjectId('000000000000000000000004'),
      title: 'Oldest',
      createdAt: iso('2026-01-01T00:00:01.000Z'),
    });

    const descTitles: string[] = [];
    let cursor: string | null = null;
    for (let page = 0; page < 4; page += 1) {
      const url = cursor
        ? `/api/v1/tracks?limit=1&cursor=${encodeURIComponent(cursor)}`
        : '/api/v1/tracks?limit=1';
      const res = await agent.get(url);
      expect(res.status).toBe(200);
      expect(res.body.items).toHaveLength(1);
      descTitles.push(res.body.items[0].title);
      cursor = res.body.nextCursor;
    }
    expect(descTitles).toEqual(['Newest', 'Tie High Id', 'Tie Low Id', 'Oldest']);
    expect(cursor).toBeNull();
    expect(t1.title).toBe('Newest');

    const ascTitles: string[] = [];
    cursor = null;
    for (let page = 0; page < 4; page += 1) {
      const params = new URLSearchParams({ limit: '1', sort: 'createdAt:asc' });
      if (cursor) params.set('cursor', cursor);
      const res = await agent.get(`/api/v1/tracks?${params.toString()}`);
      expect(res.status).toBe(200);
      ascTitles.push(res.body.items[0].title as string);
      cursor = res.body.nextCursor as string | null;
    }
    expect(ascTitles).toEqual(['Oldest', 'Tie Low Id', 'Tie High Id', 'Newest']);
    expect(cursor).toBeNull();
    expect([t2._id.toString(), t3._id.toString(), t4._id.toString()]).toHaveLength(3);
  });

  it('returns each item once across a two-item boundary that splits a timestamp tie', async () => {
    await createTrackFixture({
      title: 'A',
      createdAt: iso('2026-01-01T00:00:03.000Z'),
    });
    await createTrackFixture({
      title: 'C',
      _id: new Types.ObjectId('000000000000000000000009'),
      createdAt: iso('2026-01-01T00:00:02.000Z'),
    });
    await createTrackFixture({
      title: 'B',
      _id: new Types.ObjectId('000000000000000000000001'),
      createdAt: iso('2026-01-01T00:00:02.000Z'),
    });
    await createTrackFixture({
      title: 'D',
      createdAt: iso('2026-01-01T00:00:01.000Z'),
    });

    const first = await agent.get('/api/v1/tracks?limit=2');
    expect(first.status).toBe(200);
    expect(first.body.items.map((item: { title: string }) => item.title)).toEqual(['A', 'C']);
    expect(typeof first.body.nextCursor).toBe('string');

    const second = await agent.get(
      `/api/v1/tracks?limit=2&cursor=${encodeURIComponent(first.body.nextCursor as string)}`,
    );
    expect(second.status).toBe(200);
    expect(second.body.items.map((item: { title: string }) => item.title)).toEqual(['B', 'D']);
    expect(second.body.nextCursor).toBeNull();
  });

  it('defaults to 24 items and exposes at most 100 per page', async () => {
    const docs = Array.from({ length: 25 }, (_, index) =>
      buildTrackFixture({
        _id: new Types.ObjectId((index + 1).toString(16).padStart(24, '0')),
        title: `Track ${index + 1}`,
        createdAt: new Date(Date.UTC(2026, 0, 1, 0, 0, index)),
        updatedAt: new Date(Date.UTC(2026, 0, 1, 0, 0, index)),
      }),
    );
    await TrackModel.collection.insertMany(docs);

    const first = await agent.get('/api/v1/tracks');
    expect(first.status).toBe(200);
    expect(first.body.items).toHaveLength(24);
    expect(first.body.nextCursor).toEqual(expect.any(String));
    expect(first.body.items[0].title).toBe('Track 25');

    const second = await agent.get(
      `/api/v1/tracks?cursor=${encodeURIComponent(first.body.nextCursor as string)}`,
    );
    expect(second.status).toBe(200);
    expect(second.body.items.map((item: { title: string }) => item.title)).toEqual(['Track 1']);
    expect(second.body.nextCursor).toBeNull();

    const max = await agent.get('/api/v1/tracks?limit=100');
    expect(max.status).toBe(200);
    expect(max.body.items).toHaveLength(25);
    expect(max.body.nextCursor).toBeNull();
  });

  it('filters by search text, storage state, and category', async () => {
    const categoryA = new Types.ObjectId();
    const categoryB = new Types.ObjectId();
    await Promise.all([
      createTrackFixture({
        title: 'Midnight Signal',
        artist: 'The Waves',
        album: 'Night',
        storageState: 'local_only',
        categoryIds: [categoryA],
      }),
      createTrackFixture({
        title: 'Morning Light',
        artist: 'Signal Band',
        album: 'Dawn',
        storageState: 'db_only',
        categoryIds: [categoryB],
      }),
      createTrackFixture({
        title: 'Signal (Live)',
        artist: 'Other',
        album: 'Stage',
        storageState: 'synced',
        categoryIds: [categoryA, categoryB],
      }),
      createTrackFixture({
        title: 'Regex [test]',
        artist: 'A+B',
        album: '(paren)',
        storageState: 'local_only',
      }),
    ]);

    const search = await agent.get('/api/v1/tracks?q=SIGNAL');
    expect(search.status).toBe(200);
    expect(search.body.items).toHaveLength(3);
    expect(new Set(search.body.items.map((item: { title: string }) => item.title))).toEqual(
      new Set(['Midnight Signal', 'Morning Light', 'Signal (Live)']),
    );

    const escaped = await agent.get('/api/v1/tracks?q=%5Btest%5D');
    expect(escaped.status).toBe(200);
    expect(escaped.body.items.map((item: { title: string }) => item.title)).toEqual([
      'Regex [test]',
    ]);

    const escapedPlus = await agent.get('/api/v1/tracks?q=a%2Bb');
    expect(escapedPlus.status).toBe(200);
    expect(escapedPlus.body.items.map((item: { title: string }) => item.title)).toEqual([
      'Regex [test]',
    ]);

    const state = await agent.get('/api/v1/tracks?storageState=db_only');
    expect(state.status).toBe(200);
    expect(state.body.items.map((item: { title: string }) => item.title)).toEqual([
      'Morning Light',
    ]);

    const byCategory = await agent.get(`/api/v1/tracks?categoryId=${categoryA.toString()}`);
    expect(byCategory.status).toBe(200);
    expect(
      new Set(byCategory.body.items.map((item: { title: string }) => item.title)),
    ).toEqual(new Set(['Midnight Signal', 'Signal (Live)']));

    const combined = await agent.get(
      `/api/v1/tracks?q=signal&storageState=local_only&categoryId=${categoryA.toString()}`,
    );
    expect(combined.status).toBe(200);
    expect(combined.body.items.map((item: { title: string }) => item.title)).toEqual([
      'Midnight Signal',
    ]);
  });

  it('sorts by title and artist with cursor pagination and rejects mismatched cursors', async () => {
    await Promise.all([
      createTrackFixture({ title: 'Beta', artist: 'Zed', createdAt: iso('2026-01-01T00:00:01.000Z') }),
      createTrackFixture({ title: 'Alpha', artist: 'Yara', createdAt: iso('2026-01-01T00:00:02.000Z') }),
      createTrackFixture({ title: 'Gamma', artist: 'Xavi', createdAt: iso('2026-01-01T00:00:03.000Z') }),
    ]);

    const titleFirst = await agent.get('/api/v1/tracks?sort=title:asc&limit=2');
    expect(titleFirst.status).toBe(200);
    expect(titleFirst.body.items.map((item: { title: string }) => item.title)).toEqual([
      'Alpha',
      'Beta',
    ]);
    const titleSecond = await agent.get(
      `/api/v1/tracks?sort=title:asc&limit=2&cursor=${encodeURIComponent(titleFirst.body.nextCursor as string)}`,
    );
    expect(titleSecond.status).toBe(200);
    expect(titleSecond.body.items.map((item: { title: string }) => item.title)).toEqual([
      'Gamma',
    ]);
    expect(titleSecond.body.nextCursor).toBeNull();

    const artistDesc = await agent.get('/api/v1/tracks?sort=artist:desc&limit=2');
    expect(artistDesc.status).toBe(200);
    expect(artistDesc.body.items.map((item: { artist: string }) => item.artist)).toEqual([
      'Zed',
      'Yara',
    ]);

    const mismatched = await agent.get(
      `/api/v1/tracks?sort=title:desc&cursor=${encodeURIComponent(titleFirst.body.nextCursor as string)}`,
    );
    expect(mismatched.status).toBe(400);
    expect(mismatched.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('combines filters with cursor pagination', async () => {
    for (const index of [1, 2, 3]) {
      await createTrackFixture({
        title: `Signal ${index}`,
        createdAt: iso(`2026-01-01T00:00:0${index}.000Z`),
      });
    }
    await createTrackFixture({ title: 'Other Song', createdAt: iso('2026-01-01T00:00:09.000Z') });

    const first = await agent.get('/api/v1/tracks?q=signal&limit=2');
    expect(first.status).toBe(200);
    expect(first.body.items.map((item: { title: string }) => item.title)).toEqual([
      'Signal 3',
      'Signal 2',
    ]);

    const second = await agent.get(
      `/api/v1/tracks?q=signal&limit=2&cursor=${encodeURIComponent(first.body.nextCursor as string)}`,
    );
    expect(second.status).toBe(200);
    expect(second.body.items.map((item: { title: string }) => item.title)).toEqual(['Signal 1']);
    expect(second.body.nextCursor).toBeNull();
  });

  it('validates query parameters and cursors', async () => {
    const invalidRequests = [
      '/api/v1/tracks?limit=0',
      '/api/v1/tracks?limit=101',
      '/api/v1/tracks?limit=abc',
      '/api/v1/tracks?limit=1.5',
      '/api/v1/tracks?storageState=cloud_only',
      '/api/v1/tracks?categoryId=nope',
      '/api/v1/tracks?sort=updatedAt:desc',
      '/api/v1/tracks?q=',
      `/api/v1/tracks?q=${'a'.repeat(201)}`,
      '/api/v1/tracks?unknown=1',
      '/api/v1/tracks?cursor=not-a-valid-cursor',
      `/api/v1/tracks?cursor=${Buffer.from('{"v":1}', 'utf8').toString('base64url')}`,
    ];

    for (const url of invalidRequests) {
      const res = await agent.get(url);
      expect(res.status, url).toBe(400);
      expect(res.body.error.code, url).toBe('VALIDATION_ERROR');
    }
  });
});

describe('PATCH /api/v1/tracks/:id', () => {
  it('updates only editable metadata and categoryIds', async () => {
    const categoryA = new Types.ObjectId();
    const categoryB = new Types.ObjectId();
    const fixture = await createTrackFixture({
      title: 'Old Title',
      artist: 'Old Artist',
      album: 'Old Album',
      categoryIds: [categoryA],
      updatedAt: iso('2020-01-01T00:00:00.000Z'),
    });

    const res = await agent.patch(`/api/v1/tracks/${fixture._id.toString()}`).send({
      title: '  New Title  ',
      artist: 'New Artist',
      album: '',
      categoryIds: [categoryA.toString(), categoryB.toString()],
    });

    expect(res.status).toBe(200);
    expect(res.body.track).toMatchObject({
      id: fixture._id.toString(),
      title: 'New Title',
      artist: 'New Artist',
      album: '',
      categoryIds: [categoryA.toString(), categoryB.toString()],
      storageState: 'local_only',
    });
    expect(res.body.track.updatedAt).not.toBe(fixture.updatedAt.toISOString());

    const stored = await TrackModel.findById(fixture._id).lean().exec();
    expect(stored?.title).toBe('New Title');
    expect(stored?.artist).toBe('New Artist');
    expect(stored?.album).toBe('');
    expect(stored?.categoryIds.map((id) => id.toString())).toEqual([
      categoryA.toString(),
      categoryB.toString(),
    ]);
    expect(stored?.localFile).toBe(fixture.localFile);
    expect(stored?.storageState).toBe('local_only');
  });

  it('clears categoryIds with an empty array and leaves untouched fields alone', async () => {
    const categoryId = new Types.ObjectId();
    const fixture = await createTrackFixture({
      title: 'Keep Me',
      artist: 'Keep Artist',
      categoryIds: [categoryId],
    });

    const res = await agent.patch(`/api/v1/tracks/${fixture._id.toString()}`).send({
      categoryIds: [],
    });
    expect(res.status).toBe(200);
    expect(res.body.track).toMatchObject({
      title: 'Keep Me',
      artist: 'Keep Artist',
      categoryIds: [],
    });
  });

  it('rejects invalid bodies, unknown fields, and protected fields', async () => {
    const fixture = await createTrackFixture({ title: 'Original' });
    const url = `/api/v1/tracks/${fixture._id.toString()}`;

    const invalidBodies: unknown[] = [
      {},
      { title: '' },
      { title: '   ' },
      { title: 'x'.repeat(301) },
      { artist: 'x'.repeat(301) },
      { album: 'x'.repeat(301) },
      { categoryIds: ['not-an-id'] },
      { categoryIds: ['64b7f0c2a1b2c3d4e5f60718', '64B7F0C2A1B2C3D4E5F60718'] },
      { storageState: 'db_only' },
      { title: 'Hacked', localFile: '../../etc/passwd' },
      { sha256: 'c'.repeat(64) },
      JSON.parse('{"__proto__":{"title":"Prototype"}}') as object,
      { unknown: true },
    ];

    for (const body of invalidBodies) {
      const res = await agent.patch(url).send(body as object);
      expect(res.status, JSON.stringify(body)).toBe(400);
      expect(res.body.error.code, JSON.stringify(body)).toBe('VALIDATION_ERROR');
    }

    const stored = await TrackModel.findById(fixture._id).lean().exec();
    expect(stored?.title).toBe('Original');
    expect(stored?.storageState).toBe('local_only');
  });

  it('returns 400 for an invalid id and 404 for an unknown track', async () => {
    const invalid = await agent.patch('/api/v1/tracks/not-an-id').send({ title: 'New' });
    expect(invalid.status).toBe(400);
    expect(invalid.body.error.code).toBe('VALIDATION_ERROR');

    const missing = await agent
      .patch(`/api/v1/tracks/${MISSING_ID}`)
      .send({ title: 'New' });
    expect(missing.status).toBe(404);
    expect(missing.body).toEqual({
      error: { code: 'TRACK_NOT_FOUND', message: 'Track not found' },
    });
  });
});

describe('DELETE /api/v1/tracks/:id', () => {
  it('deletes the Mongo metadata record and its local files', async () => {
    const fileName = 'phase4-delete-test.mp3';
    const tracksDir = path.join(ctx.config.storageDir, 'tracks');
    await fs.mkdir(tracksDir, { recursive: true });
    const filePath = path.join(tracksDir, fileName);
    await fs.writeFile(filePath, 'audio-bytes');

    const fixture = await createTrackFixture({ title: 'Delete Me', localFile: fileName });
    const other = await createTrackFixture({ title: 'Keep Me' });

    const res = await agent.delete(`/api/v1/tracks/${fixture._id.toString()}`);
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ success: true });

    expect(await TrackModel.findById(fixture._id).lean().exec()).toBeNull();
    expect(await TrackModel.findById(other._id).lean().exec()).not.toBeNull();
    await expect(fs.access(filePath)).rejects.toThrow();

    const second = await agent.delete(`/api/v1/tracks/${fixture._id.toString()}`);
    expect(second.status).toBe(404);
    expect(second.body).toEqual({
      error: { code: 'TRACK_NOT_FOUND', message: 'Track not found' },
    });
  });

  it('returns 400 for an invalid id and 404 for an unknown track', async () => {
    const invalid = await agent.delete('/api/v1/tracks/not-an-id');
    expect(invalid.status).toBe(400);
    expect(invalid.body.error.code).toBe('VALIDATION_ERROR');

    const missing = await agent.delete(`/api/v1/tracks/${MISSING_ID}`);
    expect(missing.status).toBe(404);
    expect(missing.body).toEqual({
      error: { code: 'TRACK_NOT_FOUND', message: 'Track not found' },
    });
  });
});
