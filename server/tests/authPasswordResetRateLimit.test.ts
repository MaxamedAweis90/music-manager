import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { provisionStarterUser } from '../src/services/auth/provisioning.js';
import { createTestContext, type TestContext } from './helpers/testContext.js';

const EMAIL = 'owner@example.com';
const PASSWORD = 'correct-horse-battery-staple';

let ctx: TestContext;

beforeAll(async () => {
  ctx = await createTestContext(
    { STARTER_PASSWORD: PASSWORD },
    {
      authRateLimits: {
        forgotPasswordPerIp: 2,
        forgotPasswordPerAccount: 2,
        resetPassword: 1,
      },
    },
  );
  await provisionStarterUser(ctx.config);
});

afterAll(async () => {
  await ctx.close();
});

describe('password reset rate limiters', () => {
  it('enforces forgot-password and reset-password limits', async () => {
    const first = await request(ctx.app)
      .post('/api/v1/auth/forgot-password')
      .send({ email: EMAIL });
    expect(first.status).toBe(202);
    expect(ctx.mailer.passwordResets).toHaveLength(1);
    const code = ctx.mailer.passwordResets[0]!.code;

    // Within cooldown but still consumes the 2nd allowed slot; no new mail.
    const second = await request(ctx.app)
      .post('/api/v1/auth/forgot-password')
      .send({ email: EMAIL });
    expect(second.status).toBe(202);
    expect(ctx.mailer.passwordResets).toHaveLength(1);

    const blockedForgot = await request(ctx.app)
      .post('/api/v1/auth/forgot-password')
      .send({ email: EMAIL });
    expect(blockedForgot.status).toBe(429);
    expect(blockedForgot.body).toEqual({
      error: { code: 'RATE_LIMITED', message: 'Too many requests. Please try again later.' },
    });

    // Reset limiter allows one request per window per IP.
    const wrongReset = await request(ctx.app)
      .post('/api/v1/auth/reset-password')
      .send({
        email: EMAIL,
        code: code === '000000' ? '111111' : '000000',
        newPassword: 'new-long-password-123',
      });
    expect(wrongReset.status).toBe(400);

    const blockedReset = await request(ctx.app)
      .post('/api/v1/auth/reset-password')
      .send({ email: EMAIL, code, newPassword: 'new-long-password-123' });
    expect(blockedReset.status).toBe(429);
    expect(blockedReset.body).toEqual({
      error: { code: 'RATE_LIMITED', message: 'Too many requests. Please try again later.' },
    });
  });
});
