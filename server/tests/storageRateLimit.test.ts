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
    { importRateLimits: { windowMs: 60_000, max: 2 } },
  );
  const auth = await authenticateTestAgent(ctx);
  agent = auth.agent;
});

afterAll(async () => {
  await ctx.close();
});

describe('storage rate limiting', () => {
  it('rate limits repeated bulk storage and reconcile requests', async () => {
    for (let index = 0; index < 2; index += 1) {
      const res = await agent.post('/api/v1/storage/reconcile').send({});
      expect(res.status).toBe(202);
    }
    const limited = await agent.post('/api/v1/storage/reconcile').send({});
    expect(limited.status).toBe(429);
    expect(limited.body).toEqual({
      error: { code: 'RATE_LIMITED', message: 'Too many requests. Please try again later.' },
    });
  });
});
