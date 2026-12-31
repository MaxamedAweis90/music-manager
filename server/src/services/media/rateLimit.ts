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

export const DEFAULT_SEARCH_RATE_LIMITS: ImportRateLimits = {
  windowMs: 60 * 1000,
  max: 30,
};

export const DEFAULT_STORAGE_ACTION_RATE_LIMITS: ImportRateLimits = {
  windowMs: 60 * 1000,
  max: 60,
};

export const DEFAULT_SETTINGS_UPDATE_RATE_LIMITS: ImportRateLimits = {
  windowMs: 60 * 60 * 1000,
  max: 10,
};

function rateLimitHandler(_req: Request, res: Response): void {
  res.status(429).json({
    error: { code: 'RATE_LIMITED', message: 'Too many requests. Please try again later.' },
  });
}

function createRateLimiter(limits: ImportRateLimits): RateLimitRequestHandler {
  return rateLimit({
    windowMs: limits.windowMs,
    limit: limits.max,
    keyGenerator: (req: Request) => ipKeyGenerator(req.ip ?? 'unknown'),
    handler: rateLimitHandler,
    standardHeaders: 'draft-8',
    legacyHeaders: false,
  });
}

export function createImportRateLimiter(
  overrides: Partial<ImportRateLimits> = {},
): RateLimitRequestHandler {
  return createRateLimiter({ ...DEFAULT_IMPORT_RATE_LIMITS, ...overrides });
}

export function createSearchRateLimiter(
  overrides: Partial<ImportRateLimits> = {},
): RateLimitRequestHandler {
  return createRateLimiter({ ...DEFAULT_SEARCH_RATE_LIMITS, ...overrides });
}

export function createStorageActionRateLimiter(
  overrides: Partial<ImportRateLimits> = {},
): RateLimitRequestHandler {
  return createRateLimiter({ ...DEFAULT_STORAGE_ACTION_RATE_LIMITS, ...overrides });
}

export function createSettingsUpdateRateLimiter(
  overrides: Partial<ImportRateLimits> = {},
): RateLimitRequestHandler {
  return createRateLimiter({ ...DEFAULT_SETTINGS_UPDATE_RATE_LIMITS, ...overrides });
}
