import type { RequestHandler } from 'express';
import { AppError } from '../errors/AppError.js';
import type { AuthContext, AuthService } from '../services/auth/authService.js';
import { clearSessionCookie, setDeviceCookie, setSessionCookie } from '../services/auth/cookies.js';
import { DEVICE_COOKIE, SESSION_COOKIE, sha256Hex } from '../services/auth/crypto.js';
import { readCookie } from '../services/auth/http.js';

declare module 'express-serve-static-core' {
  interface Request {
    auth?: AuthContext;
  }
}

export function createRequireAuth(authService: AuthService, cookieSecure: boolean): RequestHandler {
  return async (req, res, next) => {
    const sessionToken = readCookie(req, SESSION_COOKIE);
    try {
      const context = await authService.authenticate(sessionToken);
      req.auth = context;

      if (sessionToken) {
        setSessionCookie(res, sessionToken, context.session.expiresAt, cookieSecure);
      }

      const deviceToken = readCookie(req, DEVICE_COOKIE);
      if (
        context.device &&
        deviceToken &&
        sha256Hex(deviceToken) === context.device.tokenHash
      ) {
        setDeviceCookie(res, deviceToken, context.device.expiresAt, cookieSecure);
      }

      next();
    } catch (err) {
      if (err instanceof AppError && err.code === 'UNAUTHENTICATED') {
        clearSessionCookie(res, cookieSecure);
      }
      next(err);
    }
  };
}
