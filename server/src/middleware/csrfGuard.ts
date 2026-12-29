import type { RequestHandler } from 'express';
import { AppError } from '../errors/AppError.js';

const SAFE_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);

/**
 * Defence-in-depth for cookie-based auth: reject cross-origin state-changing
 * requests using Fetch Metadata and the Origin header. Requests without an
 * Origin header (curl, server-to-server) are allowed; browser cross-origin
 * requests always carry Origin/Sec-Fetch-Site.
 */
export function createCsrfGuard(allowedOrigin: string): RequestHandler {
  return (req, _res, next) => {
    if (SAFE_METHODS.has(req.method)) {
      next();
      return;
    }

    const fetchSite = req.get('sec-fetch-site');
    if (fetchSite === 'cross-site') {
      next(new AppError(403, 'FORBIDDEN', 'Cross-site request blocked'));
      return;
    }

    const origin = req.get('origin');
    if (origin && origin !== allowedOrigin) {
      next(new AppError(403, 'FORBIDDEN', 'Cross-origin request blocked'));
      return;
    }

    next();
  };
}
