import { Router } from 'express';
import { z } from 'zod';
import { validate } from '../middleware/validate.js';
import type { AuthService } from '../services/auth/authService.js';
import {
  clearDeviceCookie,
  clearSessionCookie,
  setDeviceCookie,
  setSessionCookie,
} from '../services/auth/cookies.js';
import {
  DEVICE_COOKIE,
  MAX_PASSWORD_LENGTH,
  MIN_PASSWORD_LENGTH,
} from '../services/auth/crypto.js';
import { readCookie, requestMeta } from '../services/auth/http.js';
import type { AuthRateLimiters } from '../services/auth/rateLimit.js';

const emailSchema = z.string().trim().toLowerCase().pipe(z.email());
const objectIdSchema = z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid id');
const challengeIdSchema = z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid challenge id');

const loginBodySchema = z.object({
  email: emailSchema,
  password: z.string().min(1).max(MAX_PASSWORD_LENGTH),
});

const verifyBodySchema = z.object({
  challengeId: challengeIdSchema,
  code: z.string().regex(/^\d{6}$/, 'Code must be 6 digits'),
  saveDevice: z.boolean().default(false),
});

const resendBodySchema = z.object({
  challengeId: challengeIdSchema,
});

const forgotPasswordBodySchema = z.object({
  email: emailSchema,
});

const resetPasswordBodySchema = z.object({
  email: emailSchema,
  code: z.string().regex(/^\d{6}$/, 'Code must be 6 digits'),
  newPassword: z.string().min(MIN_PASSWORD_LENGTH).max(MAX_PASSWORD_LENGTH),
});

const changePasswordBodySchema = z
  .object({
    currentPassword: z.string().min(1).max(MAX_PASSWORD_LENGTH),
    newPassword: z.string().min(MIN_PASSWORD_LENGTH).max(MAX_PASSWORD_LENGTH),
  })
  .refine((value) => value.newPassword !== value.currentPassword, {
    message: 'New password must be different from the current password',
    path: ['newPassword'],
  });

const idParamsSchema = z.object({ id: objectIdSchema });
const updateDeviceBodySchema = z
  .object({
    name: z.string().trim().min(1).max(80).optional(),
    isMain: z.boolean().optional(),
  })
  .refine((value) => value.name !== undefined || value.isMain !== undefined, {
    message: 'Provide name or isMain',
  });

type LoginBody = z.infer<typeof loginBodySchema>;
type VerifyBody = z.infer<typeof verifyBodySchema>;
type ResendBody = z.infer<typeof resendBodySchema>;
type ForgotPasswordBody = z.infer<typeof forgotPasswordBodySchema>;
type ResetPasswordBody = z.infer<typeof resetPasswordBodySchema>;
type ChangePasswordBody = z.infer<typeof changePasswordBodySchema>;
type IdParams = z.infer<typeof idParamsSchema>;
type UpdateDeviceBody = z.infer<typeof updateDeviceBodySchema>;

export interface AuthPublicRouterDeps {
  authService: AuthService;
  rateLimiters: AuthRateLimiters;
  cookieSecure: boolean;
}

export function createAuthPublicRouter(deps: AuthPublicRouterDeps): Router {
  const { authService, rateLimiters, cookieSecure } = deps;
  const router = Router();

  router.post(
    '/login',
    rateLimiters.loginPerIp,
    rateLimiters.loginPerAccount,
    validate({ body: loginBodySchema }),
    async (req, res) => {
      const body = req.validated!.body as LoginBody;
      const deviceToken = readCookie(req, DEVICE_COOKIE);
      const result = await authService.login({
        email: body.email,
        password: body.password,
        ...requestMeta(req),
        ...(deviceToken ? { deviceToken } : {}),
      });

      if (result.status === 'authenticated') {
        setSessionCookie(res, result.sessionToken, result.sessionExpiresAt, cookieSecure);
        if (result.deviceToken && result.deviceExpiresAt) {
          setDeviceCookie(res, result.deviceToken, result.deviceExpiresAt, cookieSecure);
        }
        res.status(200).json({ status: 'authenticated' });
        return;
      }

      if (deviceToken) {
        clearDeviceCookie(res, cookieSecure);
      }
      res.status(200).json({
        status: 'verification_required',
        challengeId: result.challengeId,
      });
    },
  );

  router.post(
    '/verify',
    rateLimiters.verify,
    validate({ body: verifyBodySchema }),
    async (req, res) => {
      const body = req.validated!.body as VerifyBody;
      const result = await authService.verify({
        challengeId: body.challengeId,
        code: body.code,
        saveDevice: body.saveDevice,
        ...requestMeta(req),
      });

      setSessionCookie(res, result.sessionToken, result.sessionExpiresAt, cookieSecure);
      if (result.deviceToken && result.deviceExpiresAt) {
        setDeviceCookie(res, result.deviceToken, result.deviceExpiresAt, cookieSecure);
      }
      res.status(200).json({ status: 'authenticated' });
    },
  );

  router.post(
    '/resend',
    rateLimiters.resend,
    validate({ body: resendBodySchema }),
    async (req, res) => {
      const body = req.validated!.body as ResendBody;
      await authService.resend({ challengeId: body.challengeId });
      res.status(202).json({ status: 'sent' });
    },
  );

  router.post(
    '/forgot-password',
    rateLimiters.forgotPasswordPerIp,
    rateLimiters.forgotPasswordPerAccount,
    validate({ body: forgotPasswordBodySchema }),
    async (req, res) => {
      const body = req.validated!.body as ForgotPasswordBody;
      await authService.forgotPassword({ email: body.email, ...requestMeta(req) });
      res.status(202).json({ status: 'sent' });
    },
  );

  router.post(
    '/reset-password',
    rateLimiters.resetPassword,
    validate({ body: resetPasswordBodySchema }),
    async (req, res) => {
      const body = req.validated!.body as ResetPasswordBody;
      await authService.resetPassword({
        email: body.email,
        code: body.code,
        newPassword: body.newPassword,
      });
      clearSessionCookie(res, cookieSecure);
      clearDeviceCookie(res, cookieSecure);
      res.status(200).json({ status: 'password_reset' });
    },
  );

  return router;
}

export interface AuthProtectedRouterDeps {
  authService: AuthService;
  cookieSecure: boolean;
}

export function createAuthProtectedRouter(deps: AuthProtectedRouterDeps): Router {
  const { authService, cookieSecure } = deps;
  const router = Router();

  router.get('/me', (req, res) => {
    res.status(200).json({ email: req.auth!.user.email });
  });

  router.post('/logout', async (req, res) => {
    await authService.logout(req.auth!.user._id, req.auth!.session._id);
    clearSessionCookie(res, cookieSecure);
    res.status(200).json({ success: true });
  });

  router.post(
    '/change-password',
    validate({ body: changePasswordBodySchema }),
    async (req, res) => {
      const body = req.validated!.body as ChangePasswordBody;
      const result = await authService.changePassword(
        req.auth!.user._id,
        req.auth!.session._id,
        body.currentPassword,
        body.newPassword,
      );
      setSessionCookie(res, result.sessionToken, result.sessionExpiresAt, cookieSecure);
      res.status(200).json({ success: true });
    },
  );

  router.get('/sessions', async (req, res) => {
    const overview = await authService.listSessions(
      req.auth!.user._id,
      req.auth!.session._id.toString(),
    );
    res.status(200).json(overview);
  });

  router.delete('/sessions', async (req, res) => {
    const revoked = await authService.revokeOtherSessions(
      req.auth!.user._id,
      req.auth!.session._id,
    );
    res.status(200).json({ revoked });
  });

  router.delete('/sessions/:id', validate({ params: idParamsSchema }), async (req, res) => {
    const { id } = req.validated!.params as IdParams;
    await authService.revokeSession(req.auth!.user._id, id);
    const loggedOut = id.toLowerCase() === req.auth!.session._id.toString();
    if (loggedOut) {
      clearSessionCookie(res, cookieSecure);
    }
    res.status(200).json({ success: true, loggedOut });
  });

  router.patch(
    '/devices/:id',
    validate({ params: idParamsSchema, body: updateDeviceBodySchema }),
    async (req, res) => {
      const { id } = req.validated!.params as IdParams;
      const body = req.validated!.body as UpdateDeviceBody;
      const isCurrent = req.auth!.session.deviceId?.toString() === id.toLowerCase();
      const device = await authService.updateDevice(
        req.auth!.user._id,
        id,
        {
          ...(body.name !== undefined ? { name: body.name } : {}),
          ...(body.isMain !== undefined ? { isMain: body.isMain } : {}),
        },
        isCurrent,
      );
      res.status(200).json({ device });
    },
  );

  router.delete('/devices/:id', validate({ params: idParamsSchema }), async (req, res) => {
    const { id } = req.validated!.params as IdParams;
    const isCurrentDevice = req.auth!.session.deviceId?.toString() === id.toLowerCase();
    const result = await authService.revokeDevice(req.auth!.user._id, id);
    if (isCurrentDevice) {
      clearSessionCookie(res, cookieSecure);
      clearDeviceCookie(res, cookieSecure);
    }
    res.status(200).json({
      success: true,
      revokedSessions: result.revokedSessions,
      loggedOut: isCurrentDevice,
    });
  });

  return router;
}
