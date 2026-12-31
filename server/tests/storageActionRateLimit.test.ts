import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { authenticateTestAgent } from './helpers/authAgent.js';
import { createTestContext, type TestContext } from './helpers/testContext.js';

const PASSWORD = 'correct-horse-battery-staple';

let ctx: TestContext;
let agent: ReturnType<typeof request.agent>;

beforeAll(async () => {
  ctx = await createTestContext(
    { STARTER_PASSWORD: PASSWORD },
    { storageActionRateLimits: { windowMs: 60_000, max: 2 } },
  );
  const auth = await authenticateTestAgent(ctx);
  agent = auth.agent;
});

afterAll(async () => {
  await ctx.close();
});

describe('single-track storage action rate limiter', () => {
  it('returns 429 RATE_LIMITED after the configured number of requests', async () => {
    const path = '/api/v1/tracks/not-an-object-id/storage/push';
    const first = await agent.post(path).send();
    expect(first.status).toBe(400);
    const second = await agent.post(path).send();
    expect(second.status).toBe(400);
    const blocked = await agent.post(path).send();
    expect(blocked.status).toBe(429);
    expect(blocked.body).toEqual({
      error: { code: 'RATE_LIMITED', message: 'Too many requests. Please try again later.' },
    });
  });
});
