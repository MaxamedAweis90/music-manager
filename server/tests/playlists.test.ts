import { Types } from 'mongoose';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { PlaylistModel } from '../src/models/Playlist.js';
import { TrackModel } from '../src/models/Track.js';
import { authenticateTestAgent } from './helpers/authAgent.js';
import { createTrackFixture } from './helpers/trackFixtures.js';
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
  await Promise.all([PlaylistModel.deleteMany({}), TrackModel.deleteMany({})]);
});

async function createPlaylist(name = 'Night Drive') {
  const res = await agent.post('/api/v1/playlists').send({ name });
  expect(res.status).toBe(201);
  return res.body.playlist as {
    id: string;
    name: string;
    description: string;
    trackIds: string[];
    trackCount: number;
  };
}

describe('playlist route authentication', () => {
  it('rejects every playlist route without a session', async () => {
    const id = new Types.ObjectId().toString();
    const trackId = new Types.ObjectId().toString();
    const anonymous = request(ctx.app);

    const responses = await Promise.all([
      anonymous.get('/api/v1/playlists'),
      anonymous.post('/api/v1/playlists').send({ name: 'Nope' }),
      anonymous.get(`/api/v1/playlists/${id}`),
      anonymous.patch(`/api/v1/playlists/${id}`).send({ name: 'Nope' }),
      anonymous.delete(`/api/v1/playlists/${id}`),
      anonymous.put(`/api/v1/playlists/${id}/tracks`).send({ trackIds: [] }),
      anonymous.post(`/api/v1/playlists/${id}/tracks/${trackId}`),
      anonymous.delete(`/api/v1/playlists/${id}/tracks/${trackId}`),
    ]);

    for (const res of responses) {
      expect(res.status).toBe(401);
      expect(res.body).toEqual({
        error: { code: 'UNAUTHENTICATED', message: 'Authentication required' },
      });
    }
  });
});

describe('playlists CRUD', () => {
  it('creates, lists, updates, reads detail, and deletes playlists', async () => {
    const created = await agent.post('/api/v1/playlists').send({
      name: '  Night Drive  ',
      description: '  Late night synth  ',
    });
    expect(created.status).toBe(201);
    expect(Object.keys(created.body.playlist).sort()).toEqual(
      [
        'createdAt',
        'description',
        'id',
        'name',
        'trackCount',
        'trackIds',
        'updatedAt',
      ].sort(),
    );
    expect(created.body.playlist).toMatchObject({
      name: 'Night Drive',
      description: 'Late night synth',
      trackIds: [],
      trackCount: 0,
    });

    const id = created.body.playlist.id as string;
    const list = await agent.get('/api/v1/playlists');
    expect(list.status).toBe(200);
    expect(list.body.items).toHaveLength(1);
    expect(list.body.items[0]).toMatchObject({ id, name: 'Night Drive', trackCount: 0 });

    const detail = await agent.get(`/api/v1/playlists/${id}`);
    expect(detail.status).toBe(200);
    expect(detail.body).toEqual({
      playlist: expect.objectContaining({ id, name: 'Night Drive' }),
      tracks: [],
    });

    const updated = await agent
      .patch(`/api/v1/playlists/${id}`)
      .send({ name: 'Morning Drive', description: '' });
    expect(updated.status).toBe(200);
    expect(updated.body.playlist).toMatchObject({
      id,
      name: 'Morning Drive',
      description: '',
    });

    const deleted = await agent.delete(`/api/v1/playlists/${id}`);
    expect(deleted.status).toBe(200);
    expect(deleted.body).toEqual({ success: true });

    const missing = await agent.get(`/api/v1/playlists/${id}`);
    expect(missing.status).toBe(404);
    expect(missing.body).toEqual({
      error: { code: 'PLAYLIST_NOT_FOUND', message: 'Playlist not found' },
    });

    const secondDelete = await agent.delete(`/api/v1/playlists/${id}`);
    expect(secondDelete.status).toBe(404);
    expect(secondDelete.body.error.code).toBe('PLAYLIST_NOT_FOUND');
  });

  it('validates playlist bodies and ids', async () => {
    const invalidCreates: unknown[] = [
      {},
      { name: '' },
      { name: '   ' },
      { name: 'x'.repeat(161) },
      { name: 'Valid', description: 'x'.repeat(1001) },
      { name: 'Valid', extra: true },
    ];
    for (const body of invalidCreates) {
      const res = await agent.post('/api/v1/playlists').send(body as object);
      expect(res.status, JSON.stringify(body)).toBe(400);
      expect(res.body.error.code).toBe('VALIDATION_ERROR');
    }

    const playlist = await createPlaylist();
    const invalidPatch = await agent
      .patch(`/api/v1/playlists/${playlist.id}`)
      .send({});
    expect(invalidPatch.status).toBe(400);

    const invalidId = await agent.get('/api/v1/playlists/not-an-id');
    expect(invalidId.status).toBe(400);
    expect(invalidId.body.error.code).toBe('VALIDATION_ERROR');

    const missingPatch = await agent
      .patch(`/api/v1/playlists/${MISSING_ID}`)
      .send({ name: 'Missing' });
    expect(missingPatch.status).toBe(404);
    expect(missingPatch.body.error.code).toBe('PLAYLIST_NOT_FOUND');
  });
});

describe('playlist track ordering and integrity', () => {
  it('adds idempotently, reorders, removes, and returns tracks in persisted order', async () => {
    const tracks = await Promise.all([
      createTrackFixture({ title: 'Alpha' }),
      createTrackFixture({ title: 'Beta' }),
      createTrackFixture({ title: 'Gamma' }),
    ]);
    const [alpha, beta, gamma] = tracks.map((track) => track._id.toString());
    const playlist = await createPlaylist();

    for (const trackId of [alpha, beta, alpha]) {
      const res = await agent.post(`/api/v1/playlists/${playlist.id}/tracks/${trackId}`);
      expect(res.status).toBe(200);
    }
    expect(
      (await agent.get(`/api/v1/playlists/${playlist.id}`)).body,
    ).toMatchObject({
      playlist: { trackIds: [alpha, beta], trackCount: 2 },
      tracks: [{ title: 'Alpha' }, { title: 'Beta' }],
    });

    const reordered = await agent
      .put(`/api/v1/playlists/${playlist.id}/tracks`)
      .send({ trackIds: [gamma, beta, alpha] });
    expect(reordered.status).toBe(200);
    expect(reordered.body.playlist.trackIds).toEqual([gamma, beta, alpha]);

    const detail = await agent.get(`/api/v1/playlists/${playlist.id}`);
    expect(detail.status).toBe(200);
    expect(detail.body.playlist.trackIds).toEqual([gamma, beta, alpha]);
    expect(detail.body.tracks.map((track: { title: string }) => track.title)).toEqual([
      'Gamma',
      'Beta',
      'Alpha',
    ]);

    const removed = await agent.delete(
      `/api/v1/playlists/${playlist.id}/tracks/${beta}`,
    );
    expect(removed.status).toBe(200);
    expect(removed.body.playlist.trackIds).toEqual([gamma, alpha]);

    const removedAgain = await agent.delete(
      `/api/v1/playlists/${playlist.id}/tracks/${beta}`,
    );
    expect(removedAgain.status).toBe(200);
    expect(removedAgain.body.playlist.trackIds).toEqual([gamma, alpha]);

    const cleared = await agent
      .put(`/api/v1/playlists/${playlist.id}/tracks`)
      .send({ trackIds: [] });
    expect(cleared.status).toBe(200);
    expect(cleared.body.playlist.trackIds).toEqual([]);
  });

  it('rejects unknown track ids and duplicate ids without mutating the playlist', async () => {
    const [alpha, beta] = await Promise.all([
      createTrackFixture({ title: 'Alpha' }),
      createTrackFixture({ title: 'Beta' }),
    ]);
    const alphaId = alpha._id.toString();
    const betaId = beta._id.toString();
    const unknownId = new Types.ObjectId().toString();
    const playlist = await createPlaylist();

    const addUnknown = await agent.post(
      `/api/v1/playlists/${playlist.id}/tracks/${unknownId}`,
    );
    expect(addUnknown.status).toBe(400);
    expect(addUnknown.body.error).toEqual({
      code: 'UNKNOWN_TRACK_IDS',
      message: 'One or more tracks do not exist',
      details: { trackIds: [unknownId] },
    });

    await agent.put(`/api/v1/playlists/${playlist.id}/tracks`).send({
      trackIds: [alphaId, betaId],
    });

    const reorderUnknown = await agent
      .put(`/api/v1/playlists/${playlist.id}/tracks`)
      .send({ trackIds: [betaId, unknownId] });
    expect(reorderUnknown.status).toBe(400);
    expect(reorderUnknown.body.error.code).toBe('UNKNOWN_TRACK_IDS');
    expect(reorderUnknown.body.error.details).toEqual({ trackIds: [unknownId] });

    const duplicate = await agent
      .put(`/api/v1/playlists/${playlist.id}/tracks`)
      .send({ trackIds: [alphaId, alphaId] });
    expect(duplicate.status).toBe(400);
    expect(duplicate.body.error.code).toBe('VALIDATION_ERROR');

    const invalidId = await agent
      .put(`/api/v1/playlists/${playlist.id}/tracks`)
      .send({ trackIds: ['not-an-id'] });
    expect(invalidId.status).toBe(400);
    expect(invalidId.body.error.code).toBe('VALIDATION_ERROR');

    const detail = await agent.get(`/api/v1/playlists/${playlist.id}`);
    expect(detail.body.playlist.trackIds).toEqual([alphaId, betaId]);
    expect(detail.body.tracks.map((track: { title: string }) => track.title)).toEqual([
      'Alpha',
      'Beta',
    ]);
  });

  it('keeps playlist mutations scoped and removes deleted tracks from all playlists', async () => {
    const [alpha, beta] = await Promise.all([
      createTrackFixture({ title: 'Alpha' }),
      createTrackFixture({ title: 'Beta' }),
    ]);
    const alphaId = alpha._id.toString();
    const betaId = beta._id.toString();
    const first = await createPlaylist('First');
    const second = await createPlaylist('Second');

    await agent
      .put(`/api/v1/playlists/${first.id}/tracks`)
      .send({ trackIds: [alphaId, betaId] });
    await agent
      .put(`/api/v1/playlists/${second.id}/tracks`)
      .send({ trackIds: [betaId] });

    const unknownPlaylist = await agent.post(
      `/api/v1/playlists/${MISSING_ID}/tracks/${alphaId}`,
    );
    expect(unknownPlaylist.status).toBe(404);
    expect(unknownPlaylist.body.error.code).toBe('PLAYLIST_NOT_FOUND');

    const missingTrack = await agent.delete(
      `/api/v1/playlists/${first.id}/tracks/${MISSING_ID}`,
    );
    expect(missingTrack.status).toBe(200);

    const deleted = await agent.delete(`/api/v1/tracks/${betaId}`);
    expect(deleted.status).toBe(200);

    const firstDetail = await agent.get(`/api/v1/playlists/${first.id}`);
    const secondDetail = await agent.get(`/api/v1/playlists/${second.id}`);
    expect(firstDetail.body.playlist.trackIds).toEqual([alphaId]);
    expect(firstDetail.body.tracks.map((track: { title: string }) => track.title)).toEqual([
      'Alpha',
    ]);
    expect(secondDetail.body.playlist.trackIds).toEqual([]);
    expect(secondDetail.body.tracks).toEqual([]);
  });
});
