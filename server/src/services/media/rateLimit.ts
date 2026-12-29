import type { Request, Response } from 'express';
import { ipKeyGenerator, rateLimit, type RateLimitRequestHandler } from 'express-rate-limit';

export interface ImportRateLimits {
  windowMs: number;
  max: number;
}

export const DEFAULT_IMPORT_RATE_LIMITS: ImportRateLimits = {
  windowMs: 15 * 60 * 1000,
  max: 10,
};

function rateLimitHandler(_req: Request, res: Response): void {
  res.status(429).json({
    error: { code: 'RATE_LIMITED', message: 'Too many requests. Please try again later.' },
  });
}

export function createImportRateLimiter(
  overrides: Partial<ImportRateLimits> = {},
): RateLimitRequestHandler {
  const limits: ImportRateLimits = { ...DEFAULT_IMPORT_RATE_LIMITS, ...overrides };
  return rateLimit({
    windowMs: limits.windowMs,
    limit: limits.max,
    keyGenerator: (req: Request) => ipKeyGenerator(req.ip ?? 'unknown'),
    handler: rateLimitHandler,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
  });
}
