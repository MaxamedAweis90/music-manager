import type { NextFunction, Request, Response } from 'express';
import { describe, expect, it, vi } from 'vitest';
import { z, ZodError } from 'zod';
import { validate, type ValidatedRequestData } from '../src/middleware/validate.js';

function runValidate(
  schemas: Parameters<typeof validate>[0],
  req: Partial<Request>,
): { next: ReturnType<typeof vi.fn>; req: Request } {
  const next = vi.fn();
  const fullReq = req as Request;
  const middleware = validate(schemas);
  middleware(fullReq, {} as Response, next as unknown as NextFunction);
  return { next, req: fullReq };
}

describe('validate middleware', () => {
  it('parses and attaches valid params, query, and body to req.validated', () => {
    const { next, req } = runValidate(
      {
        params: z.object({ id: z.string().min(1) }),
        query: z.object({ page: z.coerce.number().int().min(1).default(1) }),
        body: z.object({ name: z.string().trim().min(2) }),
      },
      {
        params: { id: 'abc123' },
        query: { page: '2' },
        body: { name: '  al  ' },
      },
    );

    expect(next).toHaveBeenCalledWith();
    expect(req.validated).toEqual({
      params: { id: 'abc123' },
      query: { page: 2 },
      body: { name: 'al' },
    } satisfies ValidatedRequestData);
  });

  it('fills schema defaults for omitted query fields', () => {
    const { next, req } = runValidate(
      { query: z.object({ limit: z.coerce.number().int().default(24) }) },
      { query: {} },
    );

    expect(next).toHaveBeenCalledWith();
    expect(req.validated).toEqual({ query: { limit: 24 } });
  });

  it('forwards a ZodError to next() for invalid input', () => {
    const { next, req } = runValidate(
      { body: z.object({ name: z.string().min(2) }) },
      { body: { name: 'a' } },
    );

    expect(next).toHaveBeenCalledTimes(1);
    const error = next.mock.calls[0]?.[0];
    expect(error).toBeInstanceOf(ZodError);
    expect(req.validated).toBeUndefined();
  });

  it('leaves the original request fields untouched', () => {
    const original = { name: '  al  ' };
    const req = { body: original } as Partial<Request>;
    runValidate({ body: z.object({ name: z.string().trim() }) }, req);

    expect(req.body).toBe(original);
    expect(req.body).toEqual({ name: '  al  ' });
  });
});
