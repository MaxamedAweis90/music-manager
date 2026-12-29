import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { LoginChallengeModel } from '../src/models/LoginChallenge.js';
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
        loginPerIp: 2,
        loginPerAccount: 2,
        verify: 1,
        resend: 1,
      },
    },
  );
  await provisionStarterUser(ctx.config);
});

afterAll(async () => {
  await ctx.close();
});

describe('auth rate limiters in the app', () => {
  it('enforces login, verify, and resend limits', async () => {
    // 1st login consumes the single allowed login slot and issues a challenge.
    const firstLogin = await request(ctx.app)
      .post('/api/v1/auth/login')
      .send({ email: EMAIL, password: PASSWORD });
    expect(firstLogin.status).toBe(200);
    expect(firstLogin.body.status).toBe('verification_required');
    const challengeId = firstLogin.body.challengeId as string;
    const code = ctx.mailer.lastOtp()!.code;

    // Verify limiter (limit 1): wrong code passes limiter, next request is blocked.
    const wrongVerify = await request(ctx.app)
      .post('/api/v1/auth/verify')
      .send({ challengeId, code: '000000', saveDevice: false });
    expect(wrongVerify.status).toBe(400);

    const limitedVerify = await request(ctx.app)
      .post('/api/v1/auth/verify')
      .send({ challengeId, code, saveDevice: false });
    expect(limitedVerify.status).toBe(429);
    expect(limitedVerify.body).toEqual({
      error: { code: 'RATE_LIMITED', message: 'Too many requests. Please try again later.' },
    });

    // Resend limiter (limit 1).
    await LoginChallengeModel.updateOne(
      { _id: challengeId },
      { $set: { lastSentAt: new Date(Date.now() - 61_000) } },
    );
    const firstResend = await request(ctx.app)
      .post('/api/v1/auth/resend')
      .send({ challengeId });
    expect(firstResend.status).toBe(202);

    await LoginChallengeModel.updateOne(
      { _id: challengeId },
      { $set: { lastSentAt: new Date(Date.now() - 61_000) } },
    );
    const limitedResend = await request(ctx.app)
      .post('/api/v1/auth/resend')
      .send({ challengeId });
    expect(limitedResend.status).toBe(429);
    expect(limitedResend.body.error.code).toBe('RATE_LIMITED');
    expect(ctx.mailer.otp).toHaveLength(2);

    // Login limiter (limit 2): the next attempt is blocked before sending mail.
    const secondLogin = await request(ctx.app)
      .post('/api/v1/auth/login')
      .send({ email: EMAIL, password: 'wrong-password-123' });
    expect(secondLogin.status).toBe(401);

    const blockedLogin = await request(ctx.app)
      .post('/api/v1/auth/login')
      .send({ email: EMAIL, password: PASSWORD });
    expect(blockedLogin.status).toBe(429);
    expect(blockedLogin.body.error.code).toBe('RATE_LIMITED');
    expect(ctx.mailer.otp).toHaveLength(2);
  });
});
