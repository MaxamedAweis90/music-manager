import type { Request, Response } from 'express';
import { ipKeyGenerator, rateLimit, type RateLimitRequestHandler } from 'express-rate-limit';

export interface AuthRateLimits {
  windowMs: number;
  loginPerIp: number;
  loginPerAccount: number;
  verify: number;
  resendWindowMs: number;
  resend: number;
  forgotPasswordPerIp: number;
  forgotPasswordPerAccount: number;
  resetPassword: number;
}

export const DEFAULT_AUTH_RATE_LIMITS: AuthRateLimits = {
  windowMs: 15 * 60 * 1000,
  loginPerIp: 10,
  loginPerAccount: 10,
  verify: 10,
  resendWindowMs: 60 * 60 * 1000,
  resend: 5,
  forgotPasswordPerIp: 5,
  forgotPasswordPerAccount: 5,
  resetPassword: 10,
};

export interface AuthRateLimiters {
  loginPerIp: RateLimitRequestHandler;
  loginPerAccount: RateLimitRequestHandler;
  verify: RateLimitRequestHandler;
  resend: RateLimitRequestHandler;
  forgotPasswordPerIp: RateLimitRequestHandler;
  forgotPasswordPerAccount: RateLimitRequestHandler;
  resetPassword: RateLimitRequestHandler;
}

function rateLimitHandler(_req: Request, res: Response): void {
  res.status(429).json({
    error: { code: 'RATE_LIMITED', message: 'Too many requests. Please try again later.' },
  });
}

function ipKey(req: Request): string {
  return ipKeyGenerator(req.ip ?? 'unknown');
}

export function createAuthRateLimiters(
  overrides: Partial<AuthRateLimits> = {},
): AuthRateLimiters {
  const limits: AuthRateLimits = { ...DEFAULT_AUTH_RATE_LIMITS, ...overrides };
  const common = {
    handler: rateLimitHandler,
    standardHeaders: 'draft-8' as const,
    legacyHeaders: false,
  };

  const loginPerIp = rateLimit({
    ...common,
    windowMs: limits.windowMs,
    limit: limits.loginPerIp,
    keyGenerator: ipKey,
  });

  const loginPerAccount = rateLimit({
    ...common,
    windowMs: limits.windowMs,
    limit: limits.loginPerAccount,
    keyGenerator: (req: Request) => {
      const body = req.body as { email?: unknown } | undefined;
      const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
      return `${ipKey(req)}:${email}`;
    },
  });

  const verify = rateLimit({
    ...common,
    windowMs: limits.windowMs,
    limit: limits.verify,
    keyGenerator: ipKey,
  });

  const resend = rateLimit({
    ...common,
    windowMs: limits.resendWindowMs,
    limit: limits.resend,
    keyGenerator: ipKey,
  });

  const forgotPasswordPerIp = rateLimit({
    ...common,
    windowMs: limits.windowMs,
    limit: limits.forgotPasswordPerIp,
    keyGenerator: ipKey,
  });

  const forgotPasswordPerAccount = rateLimit({
    ...common,
    windowMs: limits.windowMs,
    limit: limits.forgotPasswordPerAccount,
    keyGenerator: (req: Request) => {
      const body = req.body as { email?: unknown } | undefined;
      const email = typeof body?.email === 'string' ? body.email.trim().toLowerCase() : '';
      return `${ipKey(req)}:${email}`;
    },
  });

  const resetPassword = rateLimit({
    ...common,
    windowMs: limits.windowMs,
    limit: limits.resetPassword,
    keyGenerator: ipKey,
  });

  return {
    loginPerIp,
    loginPerAccount,
    verify,
    resend,
    forgotPasswordPerIp,
    forgotPasswordPerAccount,
    resetPassword,
  };
}
