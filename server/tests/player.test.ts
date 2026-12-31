import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { PlaybackSessionModel } from '../src/models/PlaybackSession.js';
import { authenticateTestAgent } from './helpers/authAgent.js';
import { createTestContext, type TestContext } from './helpers/testContext.js';

const PASSWORD = 'correct-horse-battery-staple';

const TRACK_A = {
  id: 'track-a',
  title: 'Midnight Signal',
  artist: 'The Waves',
  album: 'Night Drive',
  coverUrl: '/api/v1/tracks/track-a/cover',
  durationSec: 215,
};

const TRACK_B = {
  id: 'track-b',
  title: 'Second Wind',
  artist: 'New Dawn',
  durationSec: 184,
};

let ctx: TestContext;
let agent: ReturnType<typeof request.agent>;

function sessionBody(overrides: Record<string, unknown> = {}) {
  return {
    track: TRACK_A,
    queue: [TRACK_A, TRACK_B],
    queueKind: 'playlist',
    currentTime: 42.5,
    duration: 215,
    volume: 0.65,
    muted: false,
    repeat: 'all',
    shuffle: true,
    ...overrides,
  };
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
  await PlaybackSessionModel.deleteMany({});
});

describe('playback session', () => {
  it('requires authentication', async () => {
    const anonymous = request(ctx.app);
    const responses = await Promise.all([
      anonymous.get('/api/v1/player/session'),
      anonymous.put('/api/v1/player/session').send(sessionBody()),
      anonymous.delete('/api/v1/player/session'),
    ]);
    for (const res of responses) {
      expect(res.status).toBe(401);
    }
  });

  it('returns null when nothing has been saved', async () => {
    const res = await agent.get('/api/v1/player/session');
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ session: null });
  });

  it('saves, retrieves, and overwrites the active playback session', async () => {
    const saved = await agent.put('/api/v1/player/session').send(sessionBody());
    expect(saved.status).toBe(200);
    expect(saved.body.session).toMatchObject({
      track: TRACK_A,
      queue: [TRACK_A, TRACK_B],
      queueKind: 'playlist',
      currentTime: 42.5,
      duration: 215,
      volume: 0.65,
      muted: false,
      repeat: 'all',
      shuffle: true,
    });
    expect(typeof saved.body.session.updatedAt).toBe('string');

    const fetched = await agent.get('/api/v1/player/session');
    expect(fetched.status).toBe(200);
    expect(fetched.body.session).toMatchObject(saved.body.session);

    const updated = await agent
      .put('/api/v1/player/session')
      .send(
        sessionBody({
          track: TRACK_B,
          queue: [TRACK_A, TRACK_B],
          currentTime: 12,
          repeat: 'off',
          shuffle: false,
        }),
      );
    expect(updated.status).toBe(200);
    expect(updated.body.session.track).toEqual(TRACK_B);
    expect(updated.body.session.currentTime).toBe(12);
    expect(await PlaybackSessionModel.countDocuments({}).exec()).toBe(1);

    const fetchedUpdated = await agent.get('/api/v1/player/session');
    expect(fetchedUpdated.body.session.track).toEqual(TRACK_B);
    expect(fetchedUpdated.body.session.currentTime).toBe(12);
  });

  it('normalizes queue snapshots and clears playlist-only modes for track queues', async () => {
    const res = await agent.put('/api/v1/player/session').send(
      sessionBody({
        track: TRACK_A,
        queue: [TRACK_B, TRACK_B],
        queueKind: 'tracks',
        repeat: 'all',
        shuffle: true,
      }),
    );
    expect(res.status).toBe(200);
    expect(res.body.session.track).toEqual(TRACK_A);
    expect(res.body.session.queue).toEqual([TRACK_A, TRACK_B]);
    expect(res.body.session.repeat).toBe('off');
    expect(res.body.session.shuffle).toBe(false);
  });

  it('rejects invalid sessions', async () => {
    const badTrack = await agent
      .put('/api/v1/player/session')
      .send(sessionBody({ track: { ...TRACK_A, title: '' } }));
    expect(badTrack.status).toBe(400);
    expect(badTrack.body.error.code).toBe('VALIDATION_ERROR');

    const badVolume = await agent
      .put('/api/v1/player/session')
      .send(sessionBody({ volume: 2 }));
    expect(badVolume.status).toBe(400);

    const badMode = await agent
      .put('/api/v1/player/session')
      .send(sessionBody({ repeat: 'forever' }));
    expect(badMode.status).toBe(400);
  });

  it('clears the saved session when playback is stopped', async () => {
    await agent.put('/api/v1/player/session').send(sessionBody());
    const deleted = await agent.delete('/api/v1/player/session');
    expect(deleted.status).toBe(200);
    expect(deleted.body).toEqual({ success: true });

    const res = await agent.get('/api/v1/player/session');
    expect(res.body).toEqual({ session: null });
  });
});
