import express from 'express';
import pino from 'pino';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import { z } from 'zod';
import { AppError } from '../src/errors/AppError.js';
import { createErrorHandler } from '../src/middleware/errorHandler.js';

function buildTestApp() {
  const app = express();
  app.get('/app-error', (_req, _res, next) => {
    next(new AppError(422, 'UNPROCESSABLE', 'Bad input', { field: 'name' }));
  });
  app.get('/zod-error', () => {
    z.object({ name: z.string() }).parse({ name: 123 });
  });
  app.get('/boom', () => {
    throw new Error('secret internal detail');
  });
  app.use(createErrorHandler(pino({ level: 'silent' })));
  return app;
}

describe('createErrorHandler', () => {
  it('formats AppError with code, message, and details', async () => {
    const res = await request(buildTestApp()).get('/app-error');

    expect(res.status).toBe(422);
    expect(res.body).toEqual({
      error: { code: 'UNPROCESSABLE', message: 'Bad input', details: { field: 'name' } },
    });
  });

  it('converts ZodError into a 400 VALIDATION_ERROR envelope', async () => {
    const res = await request(buildTestApp()).get('/zod-error');

    expect(res.status).toBe(400);
    expect(res.body.error.code).toBe('VALIDATION_ERROR');
    expect(res.body.error.message).toBe('Validation failed');
    expect(res.body.error.details).toEqual([
      expect.objectContaining({ path: 'name', message: expect.any(String) }),
    ]);
  });

  it('hides internal error details behind a generic 500 envelope', async () => {
    const res = await request(buildTestApp()).get('/boom');

    expect(res.status).toBe(500);
    expect(res.body).toEqual({
      error: { code: 'INTERNAL_ERROR', message: 'Internal server error' },
    });
    expect(res.text).not.toContain('secret internal detail');
  });
});
