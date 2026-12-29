import type { Request } from 'express';

export function readCookie(req: Request, name: string): string | undefined {
  const cookies = req.cookies as Record<string, unknown> | undefined;
  const value = cookies?.[name];
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

export function requestMeta(req: Request): { userAgent: string; ip: string } {
  return {
    userAgent: (req.get('user-agent') ?? '').slice(0, 512),
    ip: (req.ip ?? '').slice(0, 100),
  };
}
