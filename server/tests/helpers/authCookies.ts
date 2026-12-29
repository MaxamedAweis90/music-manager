import type { Response } from 'supertest';

export function getSetCookies(res: Response): string[] {
  const raw = res.headers['set-cookie'] as unknown;
  if (Array.isArray(raw)) return raw.map(String);
  if (typeof raw === 'string') return [raw];
  return [];
}

export function findSetCookie(res: Response, name: string): string | undefined {
  const prefix = `${name}=`;
  // Express sends multiple Set-Cookie headers for the same name when auth
  // middleware refreshes a cookie before a route clears or rotates it; the
  // browser applies them in order, so the last one is the effective value.
  return getSetCookies(res).findLast((cookie) => cookie.startsWith(prefix));
}

export function cookieValue(res: Response, name: string): string | undefined {
  const header = findSetCookie(res, name);
  if (!header) return undefined;
  const first = header.slice(name.length + 1).split(';')[0] ?? '';
  return decodeURIComponent(first);
}

export function cookieHeader(name: string, value: string): string {
  return `${name}=${value}`;
}
