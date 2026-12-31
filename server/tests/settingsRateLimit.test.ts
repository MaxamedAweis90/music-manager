import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { authenticateTestAgent } from './helpers/authAgent.js';
import { createFakeMediaEnv, type FakeMediaEnv } from './helpers/fakeYtDlp.js';
import { createTestContext, type TestContext } from './helpers/testContext.js';

const PASSWORD = 'correct-horse-battery-staple';

let ctx: TestContext;
let fake: FakeMediaEnv;
let agent: ReturnType<typeof request.agent>;

beforeAll(async () => {
  fake = await createFakeMediaEnv();
  ctx = await createTestContext(
    { STARTER_PASSWORD: PASSWORD, YT_DLP_BIN: fake.scriptPath },
    { settingsUpdateRateLimits: { windowMs: 60_000, max: 2 } },
  );
  const auth = await authenticateTestAgent(ctx);
  agent = auth.agent;
});

afterAll(async () => {
  await ctx.close();
  await fake.close();
});

describe('settings update rate limiter', () => {
  it('returns 429 RATE_LIMITED after the configured number of requests', async () => {
    const first = await agent.post('/api/v1/settings/yt-dlp/update').send();
    expect(first.status).toBe(200);
    const second = await agent.post('/api/v1/settings/yt-dlp/update').send();
    expect(second.status).toBe(200);
    const blocked = await agent.post('/api/v1/settings/yt-dlp/update').send();
    expect(blocked.status).toBe(429);
    expect(blocked.body).toEqual({
      error: { code: 'RATE_LIMITED', message: 'Too many requests. Please try again later.' },
    });
  });
});
