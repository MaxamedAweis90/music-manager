import express from 'express';
import pino from 'pino';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createErrorHandler } from '../src/middleware/errorHandler.js';
import { createHealthRouter } from '../src/routes/health.js';
import { createTestContext, type TestContext } from './helpers/testContext.js';

let ctx: TestContext;

beforeAll(async () => {
  ctx = await createTestContext();
});

afterAll(async () => {
  await ctx.close();
});

describe('GET /api/v1/health', () => {
  it('returns ok when the database is connected', async () => {
    const res = await request(ctx.app).get('/api/v1/health');

    expect(res.status).toBe(200);
    expect(res.headers['content-type']).toMatch(/application\/json/);
    expect(res.body).toEqual({ status: 'ok', db: 'connected' });
  });

  it('returns a 503 error envelope when the database is disconnected', async () => {
    const app = express();
    app.use('/api/v1/health', createHealthRouter(() => 'disconnected'));
    app.use(createErrorHandler(pino({ level: 'silent' })));

    const res = await request(app).get('/api/v1/health');

    expect(res.status).toBe(503);
    expect(res.body).toEqual({
      error: { code: 'SERVICE_UNAVAILABLE', message: 'Database is not connected' },
    });
  });

  it('does not leak x-powered-by and sets helmet headers', async () => {
    const res = await request(ctx.app).get('/api/v1/health');

    expect(res.headers['x-powered-by']).toBeUndefined();
    expect(res.headers['x-content-type-options']).toBe('nosniff');
  });

  it('sets CORS headers for the configured client origin with credentials', async () => {
    const res = await request(ctx.app)
      .get('/api/v1/health')
      .set('Origin', ctx.config.clientOrigin);

    expect(res.headers['access-control-allow-origin']).toBe(ctx.config.clientOrigin);
    expect(res.headers['access-control-allow-credentials']).toBe('true');
  });
});

describe('error envelopes', () => {
  it('returns 401 for unknown /api/v1 routes without a session', async () => {
    const res = await request(ctx.app).get('/api/v1/does-not-exist');

    expect(res.status).toBe(401);
    expect(res.body).toEqual({
      error: { code: 'UNAUTHENTICATED', message: 'Authentication required' },
    });
  });

  it('returns a 404 NOT_FOUND envelope for unknown non-API routes', async () => {
    const res = await request(ctx.app).get('/does-not-exist');

    expect(res.status).toBe(404);
    expect(res.body).toEqual({
      error: {
        code: 'NOT_FOUND',
        message: 'Route not found: GET /does-not-exist',
      },
    });
    expect(Object.keys(res.body)).toEqual(['error']);
  });

  it('returns a 400 INVALID_JSON envelope for malformed JSON', async () => {
    const res = await request(ctx.app)
      .post('/api/v1/health')
      .set('Content-Type', 'application/json')
      .send('{"broken"');

    expect(res.status).toBe(400);
    expect(res.body).toEqual({
      error: { code: 'INVALID_JSON', message: 'Malformed JSON request body' },
    });
  });

  it('returns a 413 PAYLOAD_TOO_LARGE envelope for oversized JSON bodies', async () => {
    const big = JSON.stringify({ data: 'x'.repeat(200 * 1024) });

    const res = await request(ctx.app)
      .post('/api/v1/health')
      .set('Content-Type', 'application/json')
      .send(big);

    expect(res.status).toBe(413);
    expect(res.body).toEqual({
      error: { code: 'PAYLOAD_TOO_LARGE', message: 'Request body too large' },
    });
  });
});
