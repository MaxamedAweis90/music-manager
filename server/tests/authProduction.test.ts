import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  DEVICE_COOKIE,
  SESSION_COOKIE,
} from '../src/services/auth/crypto.js';
import { provisionStarterUser } from '../src/services/auth/provisioning.js';
import {
  cookieValue,
  findSetCookie,
} from './helpers/authCookies.js';
import { createTestContext, type TestContext } from './helpers/testContext.js';

const EMAIL = 'owner@example.com';
const PASSWORD = 'correct-horse-battery-staple';

let ctx: TestContext;

beforeAll(async () => {
  ctx = await createTestContext({
    NODE_ENV: 'production',
    MAIL_TRANSPORT: 'smtp',
    SMTP_PASS: 'placeholder-app-password',
    STARTER_PASSWORD: PASSWORD,
  });
  await provisionStarterUser(ctx.config);
});

afterAll(async () => {
  await ctx.close();
});

describe('production cookie flags', () => {
  it('marks session and device cookies Secure, HttpOnly, and SameSite=Lax', async () => {
    expect(ctx.config.cookieSecure).toBe(true);

    const loginRes = await request(ctx.app)
      .post('/api/v1/auth/login')
      .send({ email: EMAIL, password: PASSWORD });
    expect(loginRes.status).toBe(200);
    expect(loginRes.body.status).toBe('verification_required');

    const code = ctx.mailer.lastOtp()!.code;
    const verifyRes = await request(ctx.app)
      .post('/api/v1/auth/verify')
      .send({ challengeId: loginRes.body.challengeId, code, saveDevice: true });
    expect(verifyRes.status).toBe(200);

    const sessionHeader = findSetCookie(verifyRes, SESSION_COOKIE);
    const deviceHeader = findSetCookie(verifyRes, DEVICE_COOKIE);
    for (const header of [sessionHeader, deviceHeader]) {
      expect(header).toBeDefined();
      expect(header).toContain('Secure');
      expect(header).toContain('HttpOnly');
      expect(header).toContain('SameSite=Lax');
      expect(header).toContain('Path=/');
    }

    // Authenticated request keeps the Secure flag on refreshed cookies.
    const session = cookieValue(verifyRes, SESSION_COOKIE)!;
    const me = await request(ctx.app)
      .get('/api/v1/auth/me')
      .set('Cookie', `${SESSION_COOKIE}=${session}`);
    expect(me.status).toBe(200);
    const refreshed = findSetCookie(me, SESSION_COOKIE);
    expect(refreshed).toContain('Secure');
    expect(refreshed).toContain('HttpOnly');
  });
});
