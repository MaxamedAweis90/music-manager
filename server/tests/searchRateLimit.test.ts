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
    { searchRateLimits: { windowMs: 60_000, max: 2 } },
  );
  const auth = await authenticateTestAgent(ctx);
  agent = auth.agent;
});

afterAll(async () => {
  await ctx.close();
});

describe('search rate limiter', () => {
  it('returns 429 RATE_LIMITED after the configured number of requests', async () => {
    const first = await agent.get('/api/v1/tracks/search');
    expect(first.status).toBe(400);
    const second = await agent.get('/api/v1/tracks/search');
    expect(second.status).toBe(400);
    const blocked = await agent.get('/api/v1/tracks/search');
    expect(blocked.status).toBe(429);
    expect(blocked.body).toEqual({
      error: { code: 'RATE_LIMITED', message: 'Too many requests. Please try again later.' },
    });
  });
});
