import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { loadConfig } from '../src/config/env.js';
import { DeviceModel } from '../src/models/Device.js';
import { LoginChallengeModel } from '../src/models/LoginChallenge.js';
import { SessionModel } from '../src/models/Session.js';
import { UserModel } from '../src/models/User.js';
import {
  DEVICE_COOKIE,
  SESSION_COOKIE,
  sha256Hex,
  verifyPassword,
} from '../src/services/auth/crypto.js';
import {
  provisionStarterUser,
  resetDevices,
} from '../src/services/auth/provisioning.js';
import {
  cookieHeader,
  cookieValue,
  findSetCookie,
} from './helpers/authCookies.js';
import { validEnv } from './helpers/env.js';
import { createTestContext, type TestContext } from './helpers/testContext.js';

const EMAIL = 'owner@example.com';
const PASSWORD = 'correct-horse-battery-staple';
const NEW_PASSWORD = 'another-long-password-123';

let ctx: TestContext;

beforeAll(async () => {
  ctx = await createTestContext({ STARTER_PASSWORD: PASSWORD });
});

afterAll(async () => {
  await ctx.close();
});

beforeEach(async () => {
  await Promise.all([
    UserModel.deleteMany({}),
    DeviceModel.deleteMany({}),
    SessionModel.deleteMany({}),
    LoginChallengeModel.deleteMany({}),
  ]);
  await provisionStarterUser(ctx.config);
  ctx.mailer.clear();
});

function send(
  method: 'get' | 'post' | 'patch' | 'delete',
  path: string,
  options: { cookie?: string; body?: unknown; origin?: string } = {},
) {
  const agent = request(ctx.app);
  const req =
    method === 'get'
      ? agent.get(path)
      : method === 'post'
        ? agent.post(path)
        : method === 'patch'
          ? agent.patch(path)
          : agent.delete(path);
  if (options.cookie) req.set('Cookie', options.cookie);
  if (options.origin) req.set('Origin', options.origin);
  if (options.body !== undefined) req.send(options.body as object);
  return req;
}

function login(
  password: string = PASSWORD,
  email: string = EMAIL,
  cookies: string[] = [],
) {
  const req = request(ctx.app)
    .post('/api/v1/auth/login')
    .send({ email, password });
  if (cookies.length > 0) req.set('Cookie', cookies);
  return req;
}

async function startChallenge(): Promise<{ challengeId: string; code: string }> {
  const res = await login();
  expect(res.status).toBe(200);
  expect(res.body.status).toBe('verification_required');
  const challengeId = res.body.challengeId as string;
  const code = ctx.mailer.lastOtp()?.code;
  if (!code) throw new Error('Expected a captured OTP code');
  return { challengeId, code };
}

async function verifyChallenge(
  challengeId: string,
  code: string,
  options: { saveDevice?: boolean; cookies?: string[] } = {},
) {
  const req = request(ctx.app).post('/api/v1/auth/verify').send({
    challengeId,
    code,
    saveDevice: options.saveDevice ?? false,
  });
  if (options.cookies && options.cookies.length > 0) {
    req.set('Cookie', options.cookies);
  }
  return req;
}

async function fullLogin(
  options: { saveDevice?: boolean } = {},
): Promise<{
  res: Awaited<ReturnType<typeof verifyChallenge>>;
  session: string;
  device: string | undefined;
  challengeId: string;
}> {
  const { challengeId, code } = await startChallenge();
  const res = await verifyChallenge(challengeId, code, {
    saveDevice: options.saveDevice ?? false,
  });
  expect(res.status).toBe(200);
  const session = cookieValue(res, SESSION_COOKIE);
  if (!session) throw new Error('Expected session cookie');
  return { res, session, device: cookieValue(res, DEVICE_COOKIE), challengeId };
}

function maxAgeSeconds(setCookieHeader: string): number {
  const match = setCookieHeader.match(/Max-Age=(\d+)/i);
  return match ? Number(match[1]) : -1;
}

describe('starter account provisioning & recovery', () => {
  it('provisions exactly one starter user and refuses a second user', async () => {
    await UserModel.deleteMany({});
    const first = await provisionStarterUser(ctx.config);
    expect(first.created).toBe(true);
    expect(await UserModel.countDocuments()).toBe(1);

    const second = await provisionStarterUser(ctx.config);
    expect(second.created).toBe(false);

    const otherConfig = loadConfig(
      validEnv({ STARTER_EMAIL: 'other@example.com', STARTER_PASSWORD: PASSWORD }),
    );
    const third = await provisionStarterUser(otherConfig);
    expect(third.created).toBe(false);

    const users = await UserModel.find({});
    expect(users).toHaveLength(1);
    expect(users[0]?.email).toBe(EMAIL);
    expect(users[0]?.passwordHash.startsWith('$argon2id$')).toBe(true);
    expect(users[0]?.passwordHash).not.toContain(PASSWORD);
  });

  it('refuses provisioning when STARTER_PASSWORD is too short', async () => {
    await UserModel.deleteMany({});
    const weakConfig = loadConfig(validEnv({ STARTER_PASSWORD: 'short' }));
    await expect(provisionStarterUser(weakConfig)).rejects.toThrow(/STARTER_PASSWORD/);
    expect(await UserModel.countDocuments()).toBe(0);
  });

  it('auth:reset-devices revokes devices/sessions and clears challenges but keeps the user', async () => {
    const { device } = await fullLogin({ saveDevice: true });
    expect(await DeviceModel.countDocuments({ revokedAt: null })).toBe(1);
    expect(await SessionModel.countDocuments({ revokedAt: null })).toBe(1);
    await LoginChallengeModel.deleteMany({});
    await startChallenge();
    expect(await LoginChallengeModel.countDocuments()).toBe(1);

    const result = await resetDevices();
    expect(result.devices).toBe(1);
    expect(result.sessions).toBe(1);
    expect(result.challenges).toBe(1);
    expect(await DeviceModel.countDocuments({ revokedAt: null })).toBe(0);
    expect(await SessionModel.countDocuments({ revokedAt: null })).toBe(0);
    expect(await LoginChallengeModel.countDocuments()).toBe(0);
    expect(await UserModel.countDocuments()).toBe(1);

    // Device trust is gone, so the saved cookie no longer skips OTP.
    const res = await login(PASSWORD, EMAIL, [cookieHeader(DEVICE_COOKIE, device!)]);
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('verification_required');
  });
});

describe('POST /api/v1/auth/login', () => {
  it('rejects an unknown email with the generic error and sends no OTP', async () => {
    const res = await login(PASSWORD, 'stranger@example.com');

    expect(res.status).toBe(401);
    expect(res.body).toEqual({
      error: { code: 'INVALID_CREDENTIALS', message: 'Invalid email or password' },
    });
    expect(await UserModel.countDocuments()).toBe(1);
    expect(await LoginChallengeModel.countDocuments()).toBe(0);
    expect(ctx.mailer.otp).toHaveLength(0);
  });

  it('rejects a wrong password with the same generic error and no OTP', async () => {
    const res = await login('wrong-password-123');

    expect(res.status).toBe(401);
    expect(res.body).toEqual({
      error: { code: 'INVALID_CREDENTIALS', message: 'Invalid email or password' },
    });
    expect(await LoginChallengeModel.countDocuments()).toBe(0);
    expect(ctx.mailer.otp).toHaveLength(0);
    expect(res.text).not.toContain('argon2');
    expect(res.text).not.toContain(EMAIL);
  });

  it('validates the request body', async () => {
    const missing = await request(ctx.app)
      .post('/api/v1/auth/login')
      .send({ email: EMAIL });
    expect(missing.status).toBe(400);
    expect(missing.body.error.code).toBe('VALIDATION_ERROR');

    const badEmail = await login(PASSWORD, 'not-an-email');
    expect(badEmail.status).toBe(400);
    expect(badEmail.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('has no signup route and no account creation endpoint', async () => {
    const res = await request(ctx.app)
      .post('/api/v1/auth/register')
      .send({ email: 'new@example.com', password: 'a-long-new-password' });
    expect(res.status).toBe(401);
    expect(await UserModel.countDocuments()).toBe(1);

    const { session } = await fullLogin();
    const authed = await send('post', '/api/v1/auth/register', {
      cookie: cookieHeader(SESSION_COOKIE, session),
      body: { email: 'new@example.com', password: 'a-long-new-password' },
    });
    expect(authed.status).toBe(404);
    expect(await UserModel.countDocuments()).toBe(1);
  });

  it('sends an OTP for a new device and stores only a keyed hash of the code', async () => {
    const res = await login();
    expect(res.status).toBe(200);
    expect(res.body.status).toBe('verification_required');
    expect(typeof res.body.challengeId).toBe('string');
    expect(findSetCookie(res, SESSION_COOKIE)).toBeUndefined();
    expect(findSetCookie(res, DEVICE_COOKIE)).toBeUndefined();

    const mail = ctx.mailer.lastOtp();
    expect(mail?.to).toBe(EMAIL);
    expect(mail?.code).toMatch(/^\d{6}$/);
    expect(mail?.expiresInMinutes).toBe(10);
    expect(mail?.deviceLabel).toBeTruthy();

    const challenge = await LoginChallengeModel.findById(res.body.challengeId);
    expect(challenge).not.toBeNull();
    expect(challenge!.codeHash).toMatch(/^[0-9a-f]{64}$/);
    expect(challenge!.codeHash).not.toBe(mail!.code);
    expect(challenge!.codeHash).not.toBe(sha256Hex(mail!.code));
    expect(Object.values(challenge!.toObject())).not.toContain(mail!.code);
    expect(challenge!.attempts).toBe(0);
    expect(challenge!.consumedAt).toBeNull();
    const ttlMs = challenge!.expiresAt.getTime() - Date.now();
    expect(ttlMs).toBeGreaterThan(9 * 60 * 1000);
    expect(ttlMs).toBeLessThanOrEqual(10 * 60 * 1000);
  });

  it('returns 503 and leaks no challenge when OTP email delivery fails', async () => {
    const spy = vi
      .spyOn(ctx.mailer, 'sendOtp')
      .mockRejectedValue(new Error('smtp down'));
    try {
      const res = await login();
      expect(res.status).toBe(503);
      expect(res.body.error.code).toBe('EMAIL_DELIVERY_FAILED');
      expect(await LoginChallengeModel.countDocuments()).toBe(0);
      expect(await SessionModel.countDocuments()).toBe(0);
    } finally {
      spy.mockRestore();
    }
  });
});

describe('POST /api/v1/auth/verify', () => {
  it('rejects a wrong code, counts attempts, and accepts the correct code once', async () => {
    const { challengeId, code } = await startChallenge();
    const wrongCode = code === '000000' ? '111111' : '000000';

    const wrong = await verifyChallenge(challengeId, wrongCode);
    expect(wrong.status).toBe(400);
    expect(wrong.body.error.code).toBe('INVALID_CODE');
    expect(wrong.body.error.details).toEqual({ attemptsRemaining: 4 });
    const afterWrong = await LoginChallengeModel.findById(challengeId);
    expect(afterWrong?.attempts).toBe(1);

    const ok = await verifyChallenge(challengeId, code);
    expect(ok.status).toBe(200);
    expect(ok.body).toEqual({ status: 'authenticated' });

    const sessionCookie = findSetCookie(ok, SESSION_COOKIE);
    expect(sessionCookie).toBeDefined();
    expect(sessionCookie).toContain('HttpOnly');
    expect(sessionCookie).toContain('SameSite=Lax');
    expect(sessionCookie).toContain('Path=/');
    expect(sessionCookie).not.toContain('Secure');
    expect(maxAgeSeconds(sessionCookie!)).toBeGreaterThan(43_000);
    expect(maxAgeSeconds(sessionCookie!)).toBeLessThanOrEqual(43_200);
    expect(findSetCookie(ok, DEVICE_COOKIE)).toBeUndefined();

    const rawSession = cookieValue(ok, SESSION_COOKIE)!;
    const sessions = await SessionModel.find({});
    expect(sessions).toHaveLength(1);
    expect(sessions[0]?.tokenHash).toBe(sha256Hex(rawSession));
    expect(sessions[0]?.tokenHash).not.toBe(rawSession);
    expect(JSON.stringify(sessions[0]?.toObject())).not.toContain(rawSession);
    expect(sessions[0]?.deviceId).toBeNull();
    const expiresIn = sessions[0]!.expiresAt.getTime() - Date.now();
    expect(expiresIn).toBeGreaterThan(11.9 * 60 * 60 * 1000);
    expect(expiresIn).toBeLessThanOrEqual(12 * 60 * 60 * 1000);

    const me = await send('get', '/api/v1/auth/me', {
      cookie: cookieHeader(SESSION_COOKIE, rawSession),
    });
    expect(me.status).toBe(200);
    expect(me.body).toEqual({ email: EMAIL });

    const replay = await verifyChallenge(challengeId, code);
    expect(replay.status).toBe(400);
    expect(replay.body.error.code).toBe('INVALID_CODE');
  });

  it('rejects an expired code', async () => {
    const { challengeId, code } = await startChallenge();
    await LoginChallengeModel.updateOne(
      { _id: challengeId },
      { $set: { expiresAt: new Date(Date.now() - 1000) } },
    );

    const res = await verifyChallenge(challengeId, code);
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_CODE');

    const resend = await request(ctx.app)
      .post('/api/v1/auth/resend')
      .send({ challengeId });
    expect(resend.status).toBe(400);
    expect(resend.body.error.code).toBe('INVALID_CHALLENGE');
  });

  it('rejects an over-attempted challenge even with the right code', async () => {
    const { challengeId, code } = await startChallenge();
    const wrongCode = code === '000000' ? '111111' : '000000';

    for (let attempt = 1; attempt <= 5; attempt += 1) {
      const res = await verifyChallenge(challengeId, wrongCode);
      expect(res.status).toBe(400);
      expect(res.body.error.code).toBe('INVALID_CODE');
      expect(res.body.error.details.attemptsRemaining).toBe(5 - attempt);
    }

    const blocked = await verifyChallenge(challengeId, code);
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe('TOO_MANY_ATTEMPTS');
    expect(await SessionModel.countDocuments()).toBe(0);
    const challenge = await LoginChallengeModel.findById(challengeId);
    expect(challenge?.attempts).toBe(5);
    expect(challenge?.consumedAt).toBeNull();
  });

  it('validates challengeId and code formats', async () => {
    const badId = await verifyChallenge('not-an-id', '123456');
    expect(badId.status).toBe(400);
    expect(badId.body.error.code).toBe('VALIDATION_ERROR');

    const badCode = await verifyChallenge('000000000000000000000000', '12345');
    expect(badCode.status).toBe(400);
    expect(badCode.body.error.code).toBe('VALIDATION_ERROR');
  });
});

describe('POST /api/v1/auth/resend', () => {
  it('enforces the 60s cooldown and issues a fresh code afterwards', async () => {
    const { challengeId, code: firstCode } = await startChallenge();

    const early = await request(ctx.app)
      .post('/api/v1/auth/resend')
      .send({ challengeId });
    expect(early.status).toBe(429);
    expect(early.body.error.code).toBe('RATE_LIMITED');
    expect(early.body.error.details.retryAfterSeconds).toBeGreaterThan(0);
    expect(early.body.error.details.retryAfterSeconds).toBeLessThanOrEqual(60);

    await LoginChallengeModel.updateOne(
      { _id: challengeId },
      { $set: { lastSentAt: new Date(Date.now() - 61_000), attempts: 3 } },
    );

    const ok = await request(ctx.app)
      .post('/api/v1/auth/resend')
      .send({ challengeId });
    expect(ok.status).toBe(202);
    expect(ok.body).toEqual({ status: 'sent' });
    expect(ctx.mailer.otp).toHaveLength(2);

    const secondCode = ctx.mailer.lastOtp()!.code;
    const challenge = await LoginChallengeModel.findById(challengeId);
    expect(challenge?.attempts).toBe(0);

    if (secondCode !== firstCode) {
      const old = await verifyChallenge(challengeId, firstCode);
      expect(old.status).toBe(400);
      expect(old.body.error.code).toBe('INVALID_CODE');
    }

    const verified = await verifyChallenge(challengeId, secondCode);
    expect(verified.status).toBe(200);
    expect(verified.body).toEqual({ status: 'authenticated' });
  });

  it('returns 503 and removes the challenge when resend mail fails', async () => {
    const { challengeId } = await startChallenge();
    await LoginChallengeModel.updateOne(
      { _id: challengeId },
      { $set: { lastSentAt: new Date(Date.now() - 61_000) } },
    );
    const spy = vi
      .spyOn(ctx.mailer, 'sendOtp')
      .mockRejectedValue(new Error('smtp down'));
    try {
      const res = await request(ctx.app)
        .post('/api/v1/auth/resend')
        .send({ challengeId });
      expect(res.status).toBe(503);
      expect(res.body.error.code).toBe('EMAIL_DELIVERY_FAILED');
      expect(await LoginChallengeModel.countDocuments()).toBe(0);
    } finally {
      spy.mockRestore();
    }
  });

  it('validates the challenge id', async () => {
    const malformed = await request(ctx.app)
      .post('/api/v1/auth/resend')
      .send({ challengeId: 'abc' });
    expect(malformed.status).toBe(400);
    expect(malformed.body.error.code).toBe('VALIDATION_ERROR');

    const missing = await request(ctx.app)
      .post('/api/v1/auth/resend')
      .send({ challengeId: '000000000000000000000000' });
    expect(missing.status).toBe(400);
    expect(missing.body.error.code).toBe('INVALID_CHALLENGE');
  });
});

describe('saved devices', () => {
  it('save-device sets a hashed trusted device and skips OTP on next login', async () => {
    const { res, session, device } = await fullLogin({ saveDevice: true });
    expect(device).toBeDefined();

    const deviceCookieHeader = findSetCookie(res, DEVICE_COOKIE);
    expect(deviceCookieHeader).toContain('HttpOnly');
    expect(deviceCookieHeader).toContain('SameSite=Lax');
    expect(deviceCookieHeader).toContain('Path=/');
    expect(deviceCookieHeader).not.toContain('Secure');
    expect(maxAgeSeconds(deviceCookieHeader!)).toBeGreaterThan(7_775_900);
    expect(maxAgeSeconds(deviceCookieHeader!)).toBeLessThanOrEqual(7_776_000);
    const sessionCookieHeader = findSetCookie(res, SESSION_COOKIE)!;
    expect(maxAgeSeconds(sessionCookieHeader)).toBeGreaterThan(2_591_900);
    expect(maxAgeSeconds(sessionCookieHeader)).toBeLessThanOrEqual(2_592_000);

    const devices = await DeviceModel.find({});
    expect(devices).toHaveLength(1);
    expect(devices[0]?.tokenHash).toBe(sha256Hex(device!));
    expect(devices[0]?.tokenHash).not.toBe(device);
    expect(JSON.stringify(devices[0]?.toObject())).not.toContain(device!);
    expect(devices[0]?.saved).toBe(true);

    const sessions = await SessionModel.find({});
    expect(sessions).toHaveLength(1);
    expect(sessions[0]?.deviceId?.toString()).toBe(devices[0]?._id.toString());

    // Logout revokes the session but keeps the saved device trust.
    const logout = await send('post', '/api/v1/auth/logout', {
      cookie: cookieHeader(SESSION_COOKIE, session),
    });
    expect(logout.status).toBe(200);
    const clearedSession = findSetCookie(logout, SESSION_COOKIE);
    expect(clearedSession).toMatch(/^uw_session=;/);
    expect(findSetCookie(logout, DEVICE_COOKIE)).toBeUndefined();
    const meAfterLogout = await send('get', '/api/v1/auth/me', {
      cookie: cookieHeader(SESSION_COOKIE, session),
    });
    expect(meAfterLogout.status).toBe(401);

    ctx.mailer.clear();
    const nextLogin = await login(PASSWORD, EMAIL, [
      cookieHeader(DEVICE_COOKIE, device!),
    ]);
    expect(nextLogin.status).toBe(200);
    expect(nextLogin.body).toEqual({ status: 'authenticated' });
    expect(ctx.mailer.otp).toHaveLength(0);
    const nextSession = cookieValue(nextLogin, SESSION_COOKIE);
    expect(nextSession).toBeDefined();
    expect(nextSession).not.toBe(session);
    expect(findSetCookie(nextLogin, DEVICE_COOKIE)).toBeDefined();

    const me = await send('get', '/api/v1/auth/me', {
      cookie: cookieHeader(SESSION_COOKIE, nextSession!),
    });
    expect(me.status).toBe(200);
    expect(await SessionModel.countDocuments({ revokedAt: null })).toBe(1);

    // A wrong password still fails even with a trusted device cookie.
    const wrongPass = await login('wrong-password-123', EMAIL, [
      cookieHeader(DEVICE_COOKIE, device!),
    ]);
    expect(wrongPass.status).toBe(401);
    expect(wrongPass.body.error.code).toBe('INVALID_CREDENTIALS');

    // An unrecognized device cookie falls back to OTP and gets cleared.
    const bogusDevice = await login(PASSWORD, EMAIL, [
      cookieHeader(DEVICE_COOKIE, 'not-a-real-device-token'),
    ]);
    expect(bogusDevice.status).toBe(200);
    expect(bogusDevice.body.status).toBe('verification_required');
    expect(ctx.mailer.otp).toHaveLength(1);
    const clearedDevice = findSetCookie(bogusDevice, DEVICE_COOKIE);
    expect(clearedDevice).toMatch(/^uw_device=;/);
  });

  it('does not save a device when saveDevice is false', async () => {
    const { device } = await fullLogin({ saveDevice: false });
    expect(device).toBeUndefined();
    expect(await DeviceModel.countDocuments()).toBe(0);

    ctx.mailer.clear();
    const again = await login();
    expect(again.status).toBe(200);
    expect(again.body.status).toBe('verification_required');
    expect(ctx.mailer.otp).toHaveLength(1);
  });
});

describe('device and session cap (5)', () => {
  it('rejects a 6th active device/session with DEVICE_LIMIT_REACHED', async () => {
    const created: Array<{ session: string; device: string }> = [];
    for (let i = 0; i < 5; i += 1) {
      const out = await fullLogin({ saveDevice: true });
      created.push({ session: out.session, device: out.device! });
    }
    expect(await SessionModel.countDocuments({ revokedAt: null })).toBe(5);
    expect(await DeviceModel.countDocuments({ revokedAt: null })).toBe(5);

    const mailCountBefore = ctx.mailer.otp.length;
    const blocked = await login();
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe('DEVICE_LIMIT_REACHED');
    expect(ctx.mailer.otp).toHaveLength(mailCountBefore);
    expect(await LoginChallengeModel.countDocuments({ consumedAt: null })).toBe(0);

    // Existing saved device can still log in by replacing its own session.
    const savedLogin = await login(PASSWORD, EMAIL, [
      cookieHeader(DEVICE_COOKIE, created[0]!.device),
    ]);
    expect(savedLogin.status).toBe(200);
    expect(savedLogin.body).toEqual({ status: 'authenticated' });
    expect(await SessionModel.countDocuments({ revokedAt: null })).toBe(5);
  });

  it('rejects saving a 6th device when 5 saved devices exist but a session was revoked', async () => {
    const created: Array<{ session: string; device: string }> = [];
    for (let i = 0; i < 5; i += 1) {
      const out = await fullLogin({ saveDevice: true });
      created.push({ session: out.session, device: out.device! });
    }

    // Revoke two other sessions (not devices) so active sessions drop below the cap.
    const deviceDocs = await DeviceModel.find({ revokedAt: null });
    const otherSessions = await SessionModel.find({
      revokedAt: null,
      tokenHash: { $ne: sha256Hex(created[0]!.session) },
    }).limit(2);
    expect(otherSessions).toHaveLength(2);
    for (const sessionDoc of otherSessions) {
      const res = await send('delete', `/api/v1/auth/sessions/${sessionDoc._id.toString()}`, {
        cookie: cookieHeader(SESSION_COOKIE, created[0]!.session),
      });
      expect(res.status).toBe(200);
    }
    expect(await SessionModel.countDocuments({ revokedAt: null })).toBe(3);
    expect(await DeviceModel.countDocuments({ revokedAt: null })).toBe(5);
    expect(deviceDocs).toHaveLength(5);

    const { challengeId, code } = await startChallenge();
    const saveAttempt = await verifyChallenge(challengeId, code, { saveDevice: true });
    expect(saveAttempt.status).toBe(403);
    expect(saveAttempt.body.error.code).toBe('DEVICE_LIMIT_REACHED');
    expect(saveAttempt.body.error.message).toMatch(/5 saved devices/i);
    // Challenge was not consumed because the device limit blocked it first.
    expect((await LoginChallengeModel.findById(challengeId))?.consumedAt).toBeNull();

    const sessionOnly = await verifyChallenge(challengeId, code, { saveDevice: false });
    expect(sessionOnly.status).toBe(200);
    expect(await SessionModel.countDocuments({ revokedAt: null })).toBe(4);
    expect(await DeviceModel.countDocuments({ revokedAt: null })).toBe(5);
  });

  it('enforces the cap at verify time if sessions fill up while a challenge is pending', async () => {
    for (let i = 0; i < 4; i += 1) {
      await fullLogin({ saveDevice: false });
    }
    const first = await startChallenge();
    const second = await startChallenge();

    const fill = await verifyChallenge(first.challengeId, first.code);
    expect(fill.status).toBe(200);
    expect(await SessionModel.countDocuments({ revokedAt: null })).toBe(5);

    const blocked = await verifyChallenge(second.challengeId, second.code);
    expect(blocked.status).toBe(403);
    expect(blocked.body.error.code).toBe('DEVICE_LIMIT_REACHED');
    expect(await SessionModel.countDocuments({ revokedAt: null })).toBe(5);
  });

  it('allows a new login after a session is revoked in Settings', async () => {
    const saved: Array<{ session: string; device: string }> = [];
    for (let i = 0; i < 5; i += 1) {
      const out = await fullLogin({ saveDevice: true });
      saved.push({ session: out.session, device: out.device! });
    }
    const listed = await send('get', '/api/v1/auth/sessions', {
      cookie: cookieHeader(SESSION_COOKIE, saved[0]!.session),
    });
    expect(listed.status).toBe(200);
    const other = (listed.body.sessions as Array<{ id: string; current: boolean }>).find(
      (item) => !item.current,
    );
    expect(other).toBeDefined();

    const revoked = await send('delete', `/api/v1/auth/sessions/${other!.id}`, {
      cookie: cookieHeader(SESSION_COOKIE, saved[0]!.session),
    });
    expect(revoked.status).toBe(200);

    const fresh = await startChallenge();
    const ok = await verifyChallenge(fresh.challengeId, fresh.code);
    expect(ok.status).toBe(200);
    expect(await SessionModel.countDocuments({ revokedAt: null })).toBe(5);
  });
});

describe('GET /sessions and device/session management', () => {
  it('lists sessions and devices with DTOs only and current markers', async () => {
    const a = await fullLogin({ saveDevice: true });
    const b = await fullLogin({ saveDevice: false });

    const res = await send('get', '/api/v1/auth/sessions', {
      cookie: cookieHeader(SESSION_COOKIE, a.session),
    });
    expect(res.status).toBe(200);
    expect(Object.keys(res.body).sort()).toEqual(['devices', 'sessions']);
    expect(res.body.sessions).toHaveLength(2);
    expect(res.body.devices).toHaveLength(1);

    const currentSession = (res.body.sessions as Array<Record<string, unknown>>).find(
      (s) => s.current === true,
    );
    expect(currentSession).toBeDefined();
    expect(Object.keys(currentSession!).sort()).toEqual(
      [
        'createdAt',
        'current',
        'deviceId',
        'deviceName',
        'expiresAt',
        'id',
        'ip',
        'lastSeenAt',
        'saved',
        'userAgent',
      ].sort(),
    );
    expect(currentSession?.saved).toBe(true);
    expect(currentSession?.deviceId).toBe(res.body.devices[0].id);

    const otherSession = (res.body.sessions as Array<Record<string, unknown>>).find(
      (s) => s.current === false,
    );
    expect(otherSession?.saved).toBe(false);
    expect(otherSession?.deviceId).toBeNull();

    const device = res.body.devices[0] as Record<string, unknown>;
    expect(Object.keys(device).sort()).toEqual(
      [
        'createdAt',
        'current',
        'expiresAt',
        'id',
        'ip',
        'isMain',
        'lastSeenAt',
        'name',
        'saved',
        'userAgent',
      ].sort(),
    );
    expect(device.current).toBe(true);
    expect(device.isMain).toBe(true);
    expect(res.text).not.toContain(a.session);
    expect(res.text).not.toContain(a.device!);
    expect(res.text).not.toContain(b.session);
    expect(res.text).not.toContain('tokenHash');
    expect(res.text).not.toContain('passwordHash');
  });

  it('renames a device and validates input', async () => {
    const a = await fullLogin({ saveDevice: true });
    const device = await DeviceModel.findOne({});
    const deviceId = device!._id.toString();

    const renamed = await send('patch', `/api/v1/auth/devices/${deviceId}`, {
      cookie: cookieHeader(SESSION_COOKIE, a.session),
      body: { name: '  My Laptop  ' },
    });
    expect(renamed.status).toBe(200);
    expect(renamed.body.device.name).toBe('My Laptop');
    expect(renamed.body.device.current).toBe(true);
    expect(renamed.body.device.isMain).toBe(true);
    expect((await DeviceModel.findById(deviceId))?.name).toBe('My Laptop');

    const empty = await send('patch', `/api/v1/auth/devices/${deviceId}`, {
      cookie: cookieHeader(SESSION_COOKIE, a.session),
      body: { name: '   ' },
    });
    expect(empty.status).toBe(400);
    expect(empty.body.error.code).toBe('VALIDATION_ERROR');

    const tooLong = await send('patch', `/api/v1/auth/devices/${deviceId}`, {
      cookie: cookieHeader(SESSION_COOKIE, a.session),
      body: { name: 'x'.repeat(81) },
    });
    expect(tooLong.status).toBe(400);

    const malformed = await send('patch', '/api/v1/auth/devices/nope', {
      cookie: cookieHeader(SESSION_COOKIE, a.session),
      body: { name: 'Valid' },
    });
    expect(malformed.status).toBe(400);
    expect(malformed.body.error.code).toBe('VALIDATION_ERROR');

    const missing = await send('patch', '/api/v1/auth/devices/000000000000000000000000', {
      cookie: cookieHeader(SESSION_COOKIE, a.session),
      body: { name: 'Valid' },
    });
    expect(missing.status).toBe(404);
    expect(missing.body.error.code).toBe('DEVICE_NOT_FOUND');
  });

  it('revokes a single session, current session, and all other sessions', async () => {
    const a = await fullLogin({ saveDevice: true });
    const b = await fullLogin({ saveDevice: false });
    const c = await fullLogin({ saveDevice: false });

    const sessions = await SessionModel.find({ revokedAt: null });
    const sessionB = await SessionModel.findOne({ tokenHash: sha256Hex(b.session) });
    const sessionA = await SessionModel.findOne({ tokenHash: sha256Hex(a.session) });
    expect(sessions).toHaveLength(3);

    const revokeB = await send('delete', `/api/v1/auth/sessions/${sessionB!._id.toString()}`, {
      cookie: cookieHeader(SESSION_COOKIE, a.session),
    });
    expect(revokeB.status).toBe(200);
    expect(revokeB.body).toEqual({ success: true, loggedOut: false });
    const meB = await send('get', '/api/v1/auth/me', {
      cookie: cookieHeader(SESSION_COOKIE, b.session),
    });
    expect(meB.status).toBe(401);
    expect(meB.body.error.code).toBe('UNAUTHENTICATED');

    const again = await send('delete', `/api/v1/auth/sessions/${sessionB!._id.toString()}`, {
      cookie: cookieHeader(SESSION_COOKIE, a.session),
    });
    expect(again.status).toBe(404);
    expect(again.body.error.code).toBe('SESSION_NOT_FOUND');

    const revokeOthers = await send('delete', '/api/v1/auth/sessions', {
      cookie: cookieHeader(SESSION_COOKIE, a.session),
    });
    expect(revokeOthers.status).toBe(200);
    expect(revokeOthers.body).toEqual({ revoked: 1 });
    const meC = await send('get', '/api/v1/auth/me', {
      cookie: cookieHeader(SESSION_COOKIE, c.session),
    });
    expect(meC.status).toBe(401);

    const meA = await send('get', '/api/v1/auth/me', {
      cookie: cookieHeader(SESSION_COOKIE, a.session),
    });
    expect(meA.status).toBe(200);

    const revokeSelf = await send('delete', `/api/v1/auth/sessions/${sessionA!._id.toString()}`, {
      cookie: cookieHeader(SESSION_COOKIE, a.session),
    });
    expect(revokeSelf.status).toBe(200);
    expect(revokeSelf.body).toEqual({ success: true, loggedOut: true });
    expect(findSetCookie(revokeSelf, SESSION_COOKIE)).toMatch(/^uw_session=;/);
    const meAfter = await send('get', '/api/v1/auth/me', {
      cookie: cookieHeader(SESSION_COOKIE, a.session),
    });
    expect(meAfter.status).toBe(401);
    // Device trust remains after revoking its session.
    expect(await DeviceModel.countDocuments({ revokedAt: null })).toBe(1);
  });

  it('revoking a device kills its sessions and its trust cookie', async () => {
    const a = await fullLogin({ saveDevice: true });
    const b = await fullLogin({ saveDevice: true });
    const deviceA = await DeviceModel.findOne({
      tokenHash: sha256Hex(a.device!),
    });
    const deviceB = await DeviceModel.findOne({
      tokenHash: sha256Hex(b.device!),
    });

    const revokeA = await send('delete', `/api/v1/auth/devices/${deviceA!._id.toString()}`, {
      cookie: cookieHeader(SESSION_COOKIE, b.session),
    });
    expect(revokeA.status).toBe(200);
    expect(revokeA.body).toEqual({ success: true, revokedSessions: 1, loggedOut: false });
    expect((await DeviceModel.findById(deviceA!._id))?.revokedAt).not.toBeNull();

    const meA = await send('get', '/api/v1/auth/me', {
      cookie: cookieHeader(SESSION_COOKIE, a.session),
    });
    expect(meA.status).toBe(401);

    // Device A cookie no longer skips OTP.
    const loginA = await login(PASSWORD, EMAIL, [
      cookieHeader(DEVICE_COOKIE, a.device!),
    ]);
    expect(loginA.status).toBe(200);
    expect(loginA.body.status).toBe('verification_required');

    // Device B can revoke itself; both cookies are cleared and session dies.
    const revokeSelf = await send('delete', `/api/v1/auth/devices/${deviceB!._id.toString()}`, {
      cookie: cookieHeader(SESSION_COOKIE, b.session),
    });
    expect(revokeSelf.status).toBe(200);
    expect(revokeSelf.body.loggedOut).toBe(true);
    expect(findSetCookie(revokeSelf, SESSION_COOKIE)).toMatch(/^uw_session=;/);
    expect(findSetCookie(revokeSelf, DEVICE_COOKIE)).toMatch(/^uw_device=;/);
    const meB = await send('get', '/api/v1/auth/me', {
      cookie: cookieHeader(SESSION_COOKIE, b.session),
    });
    expect(meB.status).toBe(401);

    const missing = await send('delete', '/api/v1/auth/devices/000000000000000000000000', {
      cookie: cookieHeader(SESSION_COOKIE, b.session),
    });
    expect(missing.status).toBe(401);
  });

  it('returns 404 for an unknown device id when authenticated', async () => {
    const a = await fullLogin({ saveDevice: true });
    const missing = await send('delete', '/api/v1/auth/devices/000000000000000000000000', {
      cookie: cookieHeader(SESSION_COOKIE, a.session),
    });
    expect(missing.status).toBe(404);
    expect(missing.body.error.code).toBe('DEVICE_NOT_FOUND');
    const malformed = await send('delete', '/api/v1/auth/devices/nope', {
      cookie: cookieHeader(SESSION_COOKIE, a.session),
    });
    expect(malformed.status).toBe(400);
    expect(malformed.body.error.code).toBe('VALIDATION_ERROR');
  });
});

describe('POST /api/v1/auth/change-password', () => {
  it('validates current password, revokes other sessions, and rotates the current session', async () => {
    const a = await fullLogin({ saveDevice: true });
    const b = await fullLogin({ saveDevice: false });
    const cookieA = cookieHeader(SESSION_COOKIE, a.session);

    const wrongCurrent = await send('post', '/api/v1/auth/change-password', {
      cookie: cookieA,
      body: { currentPassword: 'not-the-current-password', newPassword: NEW_PASSWORD },
    });
    expect(wrongCurrent.status).toBe(400);
    expect(wrongCurrent.body.error.code).toBe('INVALID_CURRENT_PASSWORD');

    const tooShort = await send('post', '/api/v1/auth/change-password', {
      cookie: cookieA,
      body: { currentPassword: PASSWORD, newPassword: 'short' },
    });
    expect(tooShort.status).toBe(400);
    expect(tooShort.body.error.code).toBe('VALIDATION_ERROR');

    const same = await send('post', '/api/v1/auth/change-password', {
      cookie: cookieA,
      body: { currentPassword: PASSWORD, newPassword: PASSWORD },
    });
    expect(same.status).toBe(400);
    expect(same.body.error.code).toBe('VALIDATION_ERROR');

    // Other session still works after failed attempts.
    const meB = await send('get', '/api/v1/auth/me', {
      cookie: cookieHeader(SESSION_COOKIE, b.session),
    });
    expect(meB.status).toBe(200);

    const ok = await send('post', '/api/v1/auth/change-password', {
      cookie: cookieA,
      body: { currentPassword: PASSWORD, newPassword: NEW_PASSWORD },
    });
    expect(ok.status).toBe(200);
    expect(ok.body).toEqual({ success: true });
    const newSession = cookieValue(ok, SESSION_COOKIE);
    expect(newSession).toBeDefined();
    expect(newSession).not.toBe(a.session);

    const oldMe = await send('get', '/api/v1/auth/me', {
      cookie: cookieA,
    });
    expect(oldMe.status).toBe(401);
    const bMe = await send('get', '/api/v1/auth/me', {
      cookie: cookieHeader(SESSION_COOKIE, b.session),
    });
    expect(bMe.status).toBe(401);
    const newMe = await send('get', '/api/v1/auth/me', {
      cookie: cookieHeader(SESSION_COOKIE, newSession!),
    });
    expect(newMe.status).toBe(200);
    expect(await SessionModel.countDocuments({ revokedAt: null })).toBe(1);

    const user = await UserModel.findOne({});
    expect(user?.passwordHash.startsWith('$argon2id$')).toBe(true);
    expect(user?.passwordHash).not.toContain(NEW_PASSWORD);
    expect(await verifyPassword(user!.passwordHash, NEW_PASSWORD)).toBe(true);
    expect(await verifyPassword(user!.passwordHash, PASSWORD)).toBe(false);

    const oldPassLogin = await login(PASSWORD);
    expect(oldPassLogin.status).toBe(401);
    expect(oldPassLogin.body.error.code).toBe('INVALID_CREDENTIALS');

    ctx.mailer.clear();
    const newPassLogin = await login(NEW_PASSWORD);
    expect(newPassLogin.status).toBe(200);
    expect(newPassLogin.body.status).toBe('verification_required');
  });
});

describe('protected routes and CSRF guard', () => {
  it('returns 401 UNAUTHENTICATED for every protected route without a session', async () => {
    const routes: Array<['get' | 'post' | 'patch' | 'delete', string]> = [
      ['get', '/api/v1/auth/me'],
      ['post', '/api/v1/auth/logout'],
      ['post', '/api/v1/auth/change-password'],
      ['get', '/api/v1/auth/sessions'],
      ['delete', '/api/v1/auth/sessions'],
      ['delete', '/api/v1/auth/sessions/000000000000000000000000'],
      ['patch', '/api/v1/auth/devices/000000000000000000000000'],
      ['delete', '/api/v1/auth/devices/000000000000000000000000'],
      ['get', '/api/v1/tracks'],
      ['post', '/api/v1/tracks/import'],
      ['get', '/api/v1/jobs'],
      ['get', '/api/v1/playlists'],
      ['get', '/api/v1/categories'],
      ['post', '/api/v1/storage/bulk'],
      ['get', '/api/v1/settings/yt-dlp'],
    ];

    for (const [method, path] of routes) {
      const res = await send(method, path);
      expect(res.status, `${method.toUpperCase()} ${path}`).toBe(401);
      expect(res.body).toEqual({
        error: { code: 'UNAUTHENTICATED', message: 'Authentication required' },
      });
    }
  });

  it('keeps health and login/verify/resend public', async () => {
    const health = await send('get', '/api/v1/health');
    expect(health.status).toBe(200);

    const loginRes = await send('post', '/api/v1/auth/login', { body: {} });
    expect(loginRes.status).toBe(400);
    expect(loginRes.body.error.code).toBe('VALIDATION_ERROR');

    const verifyRes = await send('post', '/api/v1/auth/verify', { body: {} });
    expect(verifyRes.status).toBe(400);
    expect(verifyRes.body.error.code).toBe('VALIDATION_ERROR');

    const resendRes = await send('post', '/api/v1/auth/resend', { body: {} });
    expect(resendRes.status).toBe(400);
    expect(resendRes.body.error.code).toBe('VALIDATION_ERROR');

    const forgotRes = await send('post', '/api/v1/auth/forgot-password', { body: {} });
    expect(forgotRes.status).toBe(400);
    expect(forgotRes.body.error.code).toBe('VALIDATION_ERROR');

    const resetRes = await send('post', '/api/v1/auth/reset-password', { body: {} });
    expect(resetRes.status).toBe(400);
    expect(resetRes.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('blocks cross-origin and cross-site state-changing requests', async () => {
    const evilOrigin = await request(ctx.app)
      .post('/api/v1/auth/login')
      .set('Origin', 'https://evil.example')
      .send({ email: EMAIL, password: PASSWORD });
    expect(evilOrigin.status).toBe(403);
    expect(evilOrigin.body).toEqual({
      error: { code: 'FORBIDDEN', message: 'Cross-origin request blocked' },
    });
    expect(ctx.mailer.otp).toHaveLength(0);
    expect(await LoginChallengeModel.countDocuments()).toBe(0);

    const crossSite = await request(ctx.app)
      .post('/api/v1/auth/login')
      .set('Sec-Fetch-Site', 'cross-site')
      .set('Origin', ctx.config.clientOrigin)
      .send({ email: EMAIL, password: PASSWORD });
    expect(crossSite.status).toBe(403);
    expect(crossSite.body.error.code).toBe('FORBIDDEN');
    expect(crossSite.body.error.message).toBe('Cross-site request blocked');

    const allowedOrigin = await request(ctx.app)
      .post('/api/v1/auth/login')
      .set('Origin', ctx.config.clientOrigin)
      .send({ email: EMAIL, password: 'wrong-password-123' });
    expect(allowedOrigin.status).toBe(401);
    expect(allowedOrigin.body.error.code).toBe('INVALID_CREDENTIALS');
  });

  it('does not let a cross-origin request log out an authenticated session', async () => {
    const a = await fullLogin({ saveDevice: true });
    const blocked = await send('post', '/api/v1/auth/logout', {
      cookie: cookieHeader(SESSION_COOKIE, a.session),
      origin: 'https://evil.example',
    });
    expect(blocked.status).toBe(403);
    const stillMe = await send('get', '/api/v1/auth/me', {
      cookie: cookieHeader(SESSION_COOKIE, a.session),
    });
    expect(stillMe.status).toBe(200);

    const ok = await send('post', '/api/v1/auth/logout', {
      cookie: cookieHeader(SESSION_COOKIE, a.session),
      origin: ctx.config.clientOrigin,
    });
    expect(ok.status).toBe(200);
  });
});

describe('welcome email and new-device alerts', () => {
  it('sends a welcome email once after the first successful login', async () => {
    await fullLogin({ saveDevice: false });
    expect(ctx.mailer.welcomes).toHaveLength(1);
    expect(ctx.mailer.welcomes[0]?.to).toBe(EMAIL);
    expect(ctx.mailer.deviceAlerts).toHaveLength(0);
    expect((await UserModel.findOne({}))?.welcomeEmailSentAt).not.toBeNull();

    await fullLogin({ saveDevice: false });
    expect(ctx.mailer.welcomes).toHaveLength(1);
  });

  it('sends a new-device alert for later new devices, but not the first device', async () => {
    const first = await fullLogin({ saveDevice: true });
    expect(ctx.mailer.welcomes).toHaveLength(1);
    expect(ctx.mailer.deviceAlerts).toHaveLength(0);
    expect(await DeviceModel.findOne({})).toMatchObject({ isMain: true });

    ctx.mailer.clear();
    const second = await fullLogin({ saveDevice: true });
    expect(second.device).toBeDefined();
    expect(ctx.mailer.deviceAlerts).toHaveLength(1);
    const alert = ctx.mailer.deviceAlerts[0]!;
    expect(alert.to).toBe(EMAIL);
    expect(alert.deviceName).toBe('Unknown device');
    expect(alert.ip).toBeTruthy();
    expect(alert.time).toMatch(/^\d{4}-\d{2}-\d{2}T/);
    expect(ctx.mailer.welcomes).toHaveLength(0);
    expect(first.session).toBeTruthy();

    // A recognized saved device logging in does not trigger an alert.
    ctx.mailer.clear();
    const savedLogin = await login(PASSWORD, EMAIL, [
      cookieHeader(DEVICE_COOKIE, second.device!),
    ]);
    expect(savedLogin.status).toBe(200);
    expect(savedLogin.body).toEqual({ status: 'authenticated' });
    expect(ctx.mailer.deviceAlerts).toHaveLength(0);
  });

  it('sends an alert for a new session-only login after the first login', async () => {
    await fullLogin({ saveDevice: false });
    expect(ctx.mailer.deviceAlerts).toHaveLength(0);

    ctx.mailer.clear();
    const second = await fullLogin({ saveDevice: false });
    expect(second.device).toBeUndefined();
    expect(ctx.mailer.deviceAlerts).toHaveLength(1);
    expect(ctx.mailer.deviceAlerts[0]?.deviceName).toBe('Unknown device');
    expect(ctx.mailer.welcomes).toHaveLength(0);
  });

  it('does not block login when welcome or alert email delivery fails', async () => {
    const welcomeSpy = vi
      .spyOn(ctx.mailer, 'sendWelcome')
      .mockRejectedValue(new Error('smtp down'));
    try {
      const first = await fullLogin({ saveDevice: true });
      expect(first.session).toBeTruthy();
      expect(ctx.mailer.welcomes).toHaveLength(0);
    } finally {
      welcomeSpy.mockRestore();
    }

    const alertSpy = vi
      .spyOn(ctx.mailer, 'sendNewDeviceAlert')
      .mockRejectedValue(new Error('smtp down'));
    try {
      ctx.mailer.clear();
      const second = await fullLogin({ saveDevice: true });
      expect(second.session).toBeTruthy();
      expect(ctx.mailer.deviceAlerts).toHaveLength(0);
    } finally {
      alertSpy.mockRestore();
    }
  });
});

describe('main device selection', () => {
  it('auto-marks the first device as main and lets the user choose another', async () => {
    const a = await fullLogin({ saveDevice: true });
    const b = await fullLogin({ saveDevice: true });
    const deviceA = await DeviceModel.findOne({ tokenHash: sha256Hex(a.device!) });
    const deviceB = await DeviceModel.findOne({ tokenHash: sha256Hex(b.device!) });
    expect(deviceA?.isMain).toBe(true);
    expect(deviceB?.isMain).toBe(false);

    const cookieA = cookieHeader(SESSION_COOKIE, a.session);
    const setMain = await send('patch', `/api/v1/auth/devices/${deviceB!._id.toString()}`, {
      cookie: cookieA,
      body: { isMain: true },
    });
    expect(setMain.status).toBe(200);
    expect(setMain.body.device.isMain).toBe(true);
    expect((await DeviceModel.findById(deviceA!._id))?.isMain).toBe(false);
    expect((await DeviceModel.findById(deviceB!._id))?.isMain).toBe(true);

    const listed = await send('get', '/api/v1/auth/sessions', { cookie: cookieA });
    const devices = listed.body.devices as Array<{ id: string; isMain: boolean }>;
    expect(devices.find((d) => d.id === deviceB!._id.toString())?.isMain).toBe(true);
    expect(devices.find((d) => d.id === deviceA!._id.toString())?.isMain).toBe(false);

    const renamed = await send('patch', `/api/v1/auth/devices/${deviceB!._id.toString()}`, {
      cookie: cookieA,
      body: { name: 'Studio Laptop' },
    });
    expect(renamed.status).toBe(200);
    expect(renamed.body.device).toMatchObject({ name: 'Studio Laptop', isMain: true });

    const empty = await send('patch', `/api/v1/auth/devices/${deviceB!._id.toString()}`, {
      cookie: cookieA,
      body: {},
    });
    expect(empty.status).toBe(400);
    expect(empty.body.error.code).toBe('VALIDATION_ERROR');

    const demote = await send('patch', `/api/v1/auth/devices/${deviceB!._id.toString()}`, {
      cookie: cookieA,
      body: { isMain: false },
    });
    expect(demote.status).toBe(200);
    expect(demote.body.device.isMain).toBe(false);

    const promoteA = await send('patch', `/api/v1/auth/devices/${deviceA!._id.toString()}`, {
      cookie: cookieA,
      body: { isMain: true },
    });
    expect(promoteA.status).toBe(200);
    expect(promoteA.body.device).toMatchObject({ isMain: true, current: true });
  });
});

async function requestResetCode(): Promise<string> {
  const res = await request(ctx.app)
    .post('/api/v1/auth/forgot-password')
    .send({ email: EMAIL });
  expect(res.status).toBe(202);
  expect(res.body).toEqual({ status: 'sent' });
  const mail = ctx.mailer.passwordResets.at(-1);
  if (!mail) throw new Error('Expected a captured password reset email');
  return mail.code;
}

describe('forgot password and reset password', () => {
  it('returns a generic 202 for unknown emails and sends nothing', async () => {
    const res = await request(ctx.app)
      .post('/api/v1/auth/forgot-password')
      .send({ email: 'nobody@example.com' });
    expect(res.status).toBe(202);
    expect(res.body).toEqual({ status: 'sent' });
    expect(ctx.mailer.passwordResets).toHaveLength(0);
    expect(await LoginChallengeModel.countDocuments()).toBe(0);
  });

  it('validates forgot-password and reset-password input', async () => {
    const badEmail = await request(ctx.app)
      .post('/api/v1/auth/forgot-password')
      .send({ email: 'not-an-email' });
    expect(badEmail.status).toBe(400);
    expect(badEmail.body.error.code).toBe('VALIDATION_ERROR');

    const shortPass = await request(ctx.app)
      .post('/api/v1/auth/reset-password')
      .send({ email: EMAIL, code: '123456', newPassword: 'short' });
    expect(shortPass.status).toBe(400);
    expect(shortPass.body.error.code).toBe('VALIDATION_ERROR');

    const badCode = await request(ctx.app)
      .post('/api/v1/auth/reset-password')
      .send({ email: EMAIL, code: '12345', newPassword: NEW_PASSWORD });
    expect(badCode.status).toBe(400);
    expect(badCode.body.error.code).toBe('VALIDATION_ERROR');
  });

  it('sends a hashed reset code, honours the cooldown, and rotates codes', async () => {
    const firstCode = await requestResetCode();
    expect(ctx.mailer.passwordResets).toHaveLength(1);
    const mail = ctx.mailer.passwordResets[0]!;
    expect(mail.to).toBe(EMAIL);
    expect(mail.expiresInMinutes).toBe(10);
    expect(mail.code).toMatch(/^\d{6}$/);

    const challenge = await LoginChallengeModel.findOne({ purpose: 'password_reset' });
    expect(challenge).not.toBeNull();
    expect(challenge?.codeHash).toMatch(/^[0-9a-f]{64}$/);
    expect(challenge?.codeHash).not.toBe(firstCode);
    expect(Object.values(challenge!.toObject())).not.toContain(firstCode);
    expect(challenge?.attempts).toBe(0);
    expect(challenge?.consumedAt).toBeNull();

    // Cooldown: silent no-op (still 202, no new mail/challenge).
    const cooldown = await request(ctx.app)
      .post('/api/v1/auth/forgot-password')
      .send({ email: EMAIL });
    expect(cooldown.status).toBe(202);
    expect(ctx.mailer.passwordResets).toHaveLength(1);
    expect(await LoginChallengeModel.countDocuments({ purpose: 'password_reset' })).toBe(1);

    // After 60s a new code replaces the old challenge.
    await LoginChallengeModel.updateOne(
      { _id: challenge!._id },
      { $set: { lastSentAt: new Date(Date.now() - 61_000) } },
    );
    const secondCode = await requestResetCode();
    expect(ctx.mailer.passwordResets).toHaveLength(2);
    const secondChallenge = await LoginChallengeModel.findOne({ purpose: 'password_reset' });
    expect(secondChallenge?._id.toString()).not.toBe(challenge?._id.toString());

    if (secondCode !== firstCode) {
      const old = await request(ctx.app)
        .post('/api/v1/auth/reset-password')
        .send({ email: EMAIL, code: firstCode, newPassword: NEW_PASSWORD });
      expect(old.status).toBe(400);
      expect(old.body.error.code).toBe('INVALID_CODE');
    }

    const ok = await request(ctx.app)
      .post('/api/v1/auth/reset-password')
      .send({ email: EMAIL, code: secondCode, newPassword: NEW_PASSWORD });
    expect(ok.status).toBe(200);
    expect(ok.body).toEqual({ status: 'password_reset' });
  });

  it('rejects wrong, expired, and over-attempted reset codes', async () => {
    const code = await requestResetCode();
    const wrongCode = code === '000000' ? '111111' : '000000';

    const firstWrong = await request(ctx.app)
      .post('/api/v1/auth/reset-password')
      .send({ email: EMAIL, code: wrongCode, newPassword: NEW_PASSWORD });
    expect(firstWrong.status).toBe(400);
    expect(firstWrong.body.error.code).toBe('INVALID_CODE');
    expect(firstWrong.body.error.details).toEqual({ attemptsRemaining: 4 });
    expect(firstWrong.body.error.message).toBe('Invalid or expired reset code');

    for (let attempt = 2; attempt <= 5; attempt += 1) {
      const wrong = await request(ctx.app)
        .post('/api/v1/auth/reset-password')
        .send({ email: EMAIL, code: wrongCode, newPassword: NEW_PASSWORD });
      expect(wrong.status).toBe(400);
      expect(wrong.body.error.details.attemptsRemaining).toBe(5 - attempt);
    }

    const blocked = await request(ctx.app)
      .post('/api/v1/auth/reset-password')
      .send({ email: EMAIL, code, newPassword: NEW_PASSWORD });
    expect(blocked.status).toBe(429);
    expect(blocked.body.error.code).toBe('TOO_MANY_ATTEMPTS');
  });

  it('rejects an expired reset code', async () => {
    const code = await requestResetCode();
    await LoginChallengeModel.updateMany(
      { purpose: 'password_reset' },
      { $set: { expiresAt: new Date(Date.now() - 1000) } },
    );
    const res = await request(ctx.app)
      .post('/api/v1/auth/reset-password')
      .send({ email: EMAIL, code, newPassword: NEW_PASSWORD });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_CODE');
  });

  it('returns an invalid-code error for an unknown email', async () => {
    await requestResetCode();
    const res = await request(ctx.app)
      .post('/api/v1/auth/reset-password')
      .send({ email: 'nobody@example.com', code: '123456', newPassword: NEW_PASSWORD });
    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('INVALID_CODE');
  });

  it('keeps login and password-reset challenges separated', async () => {
    const login = await startChallenge();
    const viaLoginCode = await request(ctx.app)
      .post('/api/v1/auth/reset-password')
      .send({ email: EMAIL, code: login.code, newPassword: NEW_PASSWORD });
    expect(viaLoginCode.status).toBe(400);
    expect(viaLoginCode.body.error.code).toBe('INVALID_CODE');

    const resetCode = await requestResetCode();
    const resetChallenge = await LoginChallengeModel.findOne({ purpose: 'password_reset' });
    const viaResetInVerify = await verifyChallenge(
      resetChallenge!._id.toString(),
      resetCode,
      { saveDevice: false },
    );
    expect(viaResetInVerify.status).toBe(400);
    expect(viaResetInVerify.body.error.code).toBe('INVALID_CODE');

    const viaResend = await request(ctx.app)
      .post('/api/v1/auth/resend')
      .send({ challengeId: resetChallenge!._id.toString() });
    expect(viaResend.status).toBe(400);
    expect(viaResend.body.error.code).toBe('INVALID_CHALLENGE');

    const user = await UserModel.findOne({});
    expect(await verifyPassword(user!.passwordHash, PASSWORD)).toBe(true);
  });

  it('resets the password, revokes all sessions/devices, and clears cookies', async () => {
    const a = await fullLogin({ saveDevice: true });
    const b = await fullLogin({ saveDevice: false });
    const code = await requestResetCode();

    const res = await request(ctx.app)
      .post('/api/v1/auth/reset-password')
      .send({ email: EMAIL, code, newPassword: NEW_PASSWORD });
    expect(res.status).toBe(200);
    expect(res.body).toEqual({ status: 'password_reset' });
    expect(findSetCookie(res, SESSION_COOKIE)).toMatch(/^uw_session=;/);
    expect(findSetCookie(res, DEVICE_COOKIE)).toMatch(/^uw_device=;/);

    const user = await UserModel.findOne({});
    expect(user?.passwordHash.startsWith('$argon2id$')).toBe(true);
    expect(user?.passwordHash).not.toContain(NEW_PASSWORD);
    expect(await verifyPassword(user!.passwordHash, NEW_PASSWORD)).toBe(true);
    expect(await verifyPassword(user!.passwordHash, PASSWORD)).toBe(false);

    expect(await SessionModel.countDocuments({ revokedAt: null })).toBe(0);
    expect(await DeviceModel.countDocuments({ revokedAt: null })).toBe(0);
    expect(await LoginChallengeModel.countDocuments({ purpose: 'password_reset' })).toBe(0);

    const meA = await send('get', '/api/v1/auth/me', {
      cookie: cookieHeader(SESSION_COOKIE, a.session),
    });
    expect(meA.status).toBe(401);
    const meB = await send('get', '/api/v1/auth/me', {
      cookie: cookieHeader(SESSION_COOKIE, b.session),
    });
    expect(meB.status).toBe(401);

    // Replaying the reset code is rejected.
    const replay = await request(ctx.app)
      .post('/api/v1/auth/reset-password')
      .send({ email: EMAIL, code, newPassword: 'replay-password-1234' });
    expect(replay.status).toBe(400);
    expect(replay.body.error.code).toBe('INVALID_CODE');

    const oldLogin = await login(PASSWORD);
    expect(oldLogin.status).toBe(401);
    expect(oldLogin.body.error.code).toBe('INVALID_CREDENTIALS');

    ctx.mailer.clear();
    const newLogin = await login(NEW_PASSWORD);
    expect(newLogin.status).toBe(200);
    expect(newLogin.body.status).toBe('verification_required');
    expect(ctx.mailer.lastOtp()?.code).toMatch(/^\d{6}$/);
  });

  it('returns 503 and removes the challenge when reset email delivery fails', async () => {
    const spy = vi
      .spyOn(ctx.mailer, 'sendPasswordReset')
      .mockRejectedValue(new Error('smtp down'));
    try {
      const res = await request(ctx.app)
        .post('/api/v1/auth/forgot-password')
        .send({ email: EMAIL });
      expect(res.status).toBe(503);
      expect(res.body.error.code).toBe('EMAIL_DELIVERY_FAILED');
      expect(await LoginChallengeModel.countDocuments({ purpose: 'password_reset' })).toBe(0);
    } finally {
      spy.mockRestore();
    }
  });
});

