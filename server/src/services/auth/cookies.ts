import type { Response } from 'express';
import { DEVICE_COOKIE, SESSION_COOKIE } from './crypto.js';

function baseCookieOptions(cookieSecure: boolean) {
  return {
    httpOnly: true,
    sameSite: 'lax' as const,
    secure: cookieSecure,
    path: '/',
  };
}

function maxAgeUntil(expiresAt: Date): number {
  return Math.max(0, expiresAt.getTime() - Date.now());
}

export function setSessionCookie(
  res: Response,
  token: string,
  expiresAt: Date,
  cookieSecure: boolean,
): void {
  res.cookie(SESSION_COOKIE, token, {
    ...baseCookieOptions(cookieSecure),
    maxAge: maxAgeUntil(expiresAt),
  });
}

export function clearSessionCookie(res: Response, cookieSecure: boolean): void {
  res.clearCookie(SESSION_COOKIE, baseCookieOptions(cookieSecure));
}

export function setDeviceCookie(
  res: Response,
  token: string,
  expiresAt: Date,
  cookieSecure: boolean,
): void {
  res.cookie(DEVICE_COOKIE, token, {
    ...baseCookieOptions(cookieSecure),
    maxAge: maxAgeUntil(expiresAt),
  });
}

export function clearDeviceCookie(res: Response, cookieSecure: boolean): void {
  res.clearCookie(DEVICE_COOKIE, baseCookieOptions(cookieSecure));
}
