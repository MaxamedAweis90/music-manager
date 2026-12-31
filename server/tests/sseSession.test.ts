import http from 'node:http';
import request from 'supertest';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { JobModel } from '../src/models/Job.js';
import { SessionModel } from '../src/models/Session.js';
import { provisionStarterUser } from '../src/services/auth/provisioning.js';
import type { JobEventHub } from '../src/services/jobs/sseHub.js';
import { createTestContext, type TestContext } from './helpers/testContext.js';

const PASSWORD = 'correct-horse-battery-staple';

let ctx: TestContext;

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function waitFor(check: () => boolean, timeoutMs = 2000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    if (check()) return;
    await delay(20);
  }
  throw new Error('Timed out waiting for condition');
}

function sessionCookieFrom(res: request.Response): string {
  const raw = res.headers['set-cookie'];
  const cookies = Array.isArray(raw) ? raw : raw ? [raw] : [];
  const session = cookies.find((cookie) => cookie.startsWith('uw_session='));
  if (!session) throw new Error('Missing session cookie');
  return session.split(';')[0]!;
}

async function loginSessionCookie(): Promise<string> {
  const login = await request(ctx.app)
    .post('/api/v1/auth/login')
    .send({ email: ctx.config.starterEmail, password: PASSWORD });
  expect(login.status).toBe(200);
  if (login.body.status === 'authenticated') {
    return sessionCookieFrom(login);
  }
  const otp = ctx.mailer.lastOtp();
  if (!otp) throw new Error('Missing OTP');
  const verify = await request(ctx.app)
    .post('/api/v1/auth/verify')
    .send({ challengeId: login.body.challengeId, code: otp.code, saveDevice: false });
  expect(verify.status).toBe(200);
  return sessionCookieFrom(verify);
}

interface StreamHandle {
  statusCode: number | undefined;
  body: () => string;
  closed: Promise<void>;
  destroy: () => void;
}

function openSse(port: number, path: string, cookie: string): Promise<StreamHandle> {
  return new Promise((resolve, reject) => {
    const req = http.get(
      { host: '127.0.0.1', port, path, headers: { Cookie: cookie } },
      (res) => {
        res.setEncoding('utf8');
        let body = '';
        let resolveClosed: () => void = () => undefined;
        const closed = new Promise<void>((resolvePromise) => {
          resolveClosed = resolvePromise;
        });
        let finished = false;
        const finish = (): void => {
          if (finished) return;
          finished = true;
          resolveClosed();
        };
        res.on('data', (chunk: string) => {
          body += chunk;
        });
        res.on('end', finish);
        res.on('close', finish);
        res.on('error', (error) => {
          if (!finished) reject(error);
        });
        resolve({
          statusCode: res.statusCode,
          body: () => body,
          closed,
          destroy: () => req.destroy(),
        });
      },
    );
    req.on('error', (error) => {
      if (error.message !== 'socket hang up') reject(error);
    });
  });
}

async function createQueuedJob(): Promise<string> {
  const job = await JobModel.create({
    type: 'import_url',
    status: 'queued',
    stage: 'queued',
    progress: 0,
    payload: { url: 'https://www.youtube.com/watch?v=sseSession', preset: 'mp3_128' },
  });
  return job._id.toString();
}

beforeAll(async () => {
  ctx = await createTestContext(
    { STARTER_PASSWORD: PASSWORD },
    { sseSessionCheckMs: 50 },
  );
  await provisionStarterUser(ctx.config);
});

afterAll(async () => {
  await ctx.close();
});

beforeEach(async () => {
  await JobModel.deleteMany({});
});

afterEach(async () => {
  await SessionModel.updateMany({}, { $set: { revokedAt: new Date() } });
  const hub = ctx.app.locals.jobEventHub as JobEventHub;
  hub.clear();
});

describe('SSE session revalidation', () => {
  it('closes an active stream when its session is revoked', async () => {
    const cookie = await loginSessionCookie();
    const jobId = await createQueuedJob();
    const server = ctx.app.listen(0, '127.0.0.1');
    await new Promise<void>((resolve) => server.once('listening', () => resolve()));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Missing port');
    const hub = ctx.app.locals.jobEventHub as JobEventHub;

    let stream: StreamHandle | null = null;
    try {
      stream = await openSse(address.port, `/api/v1/jobs/${jobId}/events`, cookie);
      expect(stream.statusCode).toBe(200);
      await waitFor(() => stream!.body().includes('event: queued'));

      const logout = await request(ctx.app)
        .post('/api/v1/auth/logout')
        .set('Cookie', cookie);
      expect(logout.status).toBe(200);

      await Promise.race([
        stream.closed,
        delay(2000).then(() => Promise.reject(new Error('SSE stream did not close'))),
      ]);
      await waitFor(() => hub.listenerCount(jobId) === 0);
    } finally {
      stream?.destroy();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('closes an active stream when its session expires', async () => {
    const cookie = await loginSessionCookie();
    const jobId = await createQueuedJob();
    const server = ctx.app.listen(0, '127.0.0.1');
    await new Promise<void>((resolve) => server.once('listening', () => resolve()));
    const address = server.address();
    if (!address || typeof address === 'string') throw new Error('Missing port');
    const hub = ctx.app.locals.jobEventHub as JobEventHub;

    let stream: StreamHandle | null = null;
    try {
      stream = await openSse(address.port, `/api/v1/jobs/${jobId}/events`, cookie);
      expect(stream.statusCode).toBe(200);
      await waitFor(() => stream!.body().includes('event: queued'));

      await SessionModel.updateMany(
        {},
        { $set: { expiresAt: new Date(Date.now() - 1000) } },
      );

      await Promise.race([
        stream.closed,
        delay(2000).then(() => Promise.reject(new Error('SSE stream did not close'))),
      ]);
      await waitFor(() => hub.listenerCount(jobId) === 0);
    } finally {
      stream?.destroy();
      await new Promise<void>((resolve) => server.close(() => resolve()));
    }
  });

  it('rejects unauthenticated streams with 401', async () => {
    const jobId = await createQueuedJob();
    const res = await request(ctx.app).get(`/api/v1/jobs/${jobId}/events`);
    expect(res.status).toBe(401);
  });
});
