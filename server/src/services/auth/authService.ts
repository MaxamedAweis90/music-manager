import mongoose, { type HydratedDocument, type Types } from 'mongoose';
import type { Logger } from 'pino';
import type { AppConfig } from '../../config/env.js';
import { AppError } from '../../errors/AppError.js';
import { DeviceModel, type DeviceDoc } from '../../models/Device.js';
import { LoginChallengeModel } from '../../models/LoginChallenge.js';
import { SessionModel, type SessionDoc } from '../../models/Session.js';
import { UserModel, type UserDoc } from '../../models/User.js';
import {
  CHALLENGE_TTL_MS,
  DEVICE_TTL_MS,
  MAX_ACTIVE_SESSIONS,
  MAX_SAVED_DEVICES,
  OTP_MAX_ATTEMPTS,
  OTP_RESEND_COOLDOWN_MS,
  SAVED_SESSION_TTL_MS,
  SESSION_TTL_MS,
  deriveDeviceLabel,
  generateOtpCode,
  generateToken,
  hashOtp,
  hashPassword,
  safeEqualHex,
  sha256Hex,
  verifyPassword,
} from './crypto.js';
import type { Mailer } from './mailer.js';

const AUTH_REQUIRED_MESSAGE = 'Authentication required';
const INVALID_CREDENTIALS_MESSAGE = 'Invalid email or password';
const INVALID_CODE_MESSAGE = 'Invalid or expired verification code';
const INVALID_RESET_CODE_MESSAGE = 'Invalid or expired reset code';
const DEVICE_LIMIT_MESSAGE =
  'Maximum of 5 active devices reached. Revoke a device in Settings first.';
const SAVED_DEVICE_LIMIT_MESSAGE =
  'Maximum of 5 saved devices reached. Remove a device in Settings first.';

export interface RequestMeta {
  userAgent: string;
  ip: string;
}

export interface AuthContext {
  user: UserDoc;
  session: SessionDoc;
  device?: DeviceDoc;
}

export type LoginResult =
  | {
      status: 'authenticated';
      sessionToken: string;
      sessionExpiresAt: Date;
      deviceToken?: string;
      deviceExpiresAt?: Date;
    }
  | { status: 'verification_required'; challengeId: string };

export interface LoginInput extends RequestMeta {
  email: string;
  password: string;
  deviceToken?: string;
}

export interface VerifyInput extends RequestMeta {
  challengeId: string;
  code: string;
  saveDevice: boolean;
}

export interface VerifyResult {
  sessionToken: string;
  sessionExpiresAt: Date;
  deviceToken?: string;
  deviceExpiresAt?: Date;
}

export interface ChangePasswordResult {
  sessionToken: string;
  sessionExpiresAt: Date;
}

export interface ForgotPasswordInput {
  email: string;
  ip?: string;
  userAgent?: string;
}

export interface ResetPasswordInput {
  email: string;
  code: string;
  newPassword: string;
}

export interface DeviceUpdateInput {
  name?: string;
  isMain?: boolean;
}

export interface SessionDTO {
  id: string;
  deviceId: string | null;
  deviceName: string;
  saved: boolean;
  ip: string;
  userAgent: string;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: string;
  current: boolean;
}

export interface DeviceDTO {
  id: string;
  name: string;
  saved: boolean;
  isMain: boolean;
  ip: string;
  userAgent: string;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: string;
  current: boolean;
}

export interface SessionsOverview {
  sessions: SessionDTO[];
  devices: DeviceDTO[];
}

export interface RevokeDeviceResult {
  revokedSessions: number;
}

export interface AuthService {
  login(input: LoginInput): Promise<LoginResult>;
  verify(input: VerifyInput): Promise<VerifyResult>;
  resend(input: { challengeId: string }): Promise<void>;
  forgotPassword(input: ForgotPasswordInput): Promise<void>;
  resetPassword(input: ResetPasswordInput): Promise<void>;
  authenticate(sessionToken?: string): Promise<AuthContext>;
  isSessionActive(sessionId: Types.ObjectId): Promise<boolean>;
  logout(userId: Types.ObjectId, sessionId: Types.ObjectId): Promise<void>;
  changePassword(
    userId: Types.ObjectId,
    sessionId: Types.ObjectId,
    currentPassword: string,
    newPassword: string,
  ): Promise<ChangePasswordResult>;
  listSessions(userId: Types.ObjectId, currentSessionId: string): Promise<SessionsOverview>;
  revokeSession(userId: Types.ObjectId, sessionId: string): Promise<void>;
  revokeOtherSessions(
    userId: Types.ObjectId,
    currentSessionId: Types.ObjectId,
  ): Promise<number>;
  revokeDevice(userId: Types.ObjectId, deviceId: string): Promise<RevokeDeviceResult>;
  updateDevice(
    userId: Types.ObjectId,
    deviceId: string,
    updates: DeviceUpdateInput,
    isCurrent: boolean,
  ): Promise<DeviceDTO>;
}

export interface AuthServiceDeps {
  config: AppConfig;
  logger: Logger;
  mailer: Mailer;
  now?: () => Date;
}

function toObjectId(value: string): Types.ObjectId | null {
  return mongoose.Types.ObjectId.isValid(value)
    ? new mongoose.Types.ObjectId(value)
    : null;
}

function toSessionDTO(
  session: SessionDoc,
  currentSessionId: string,
  deviceName: string,
): SessionDTO {
  const id = session._id.toString();
  return {
    id,
    deviceId: session.deviceId ? session.deviceId.toString() : null,
    deviceName,
    saved: Boolean(session.deviceId),
    ip: session.ip,
    userAgent: session.userAgent,
    createdAt: session.createdAt.toISOString(),
    lastSeenAt: session.lastSeenAt.toISOString(),
    expiresAt: session.expiresAt.toISOString(),
    current: id === currentSessionId,
  };
}

function toDeviceDTO(device: DeviceDoc, current: boolean): DeviceDTO {
  return {
    id: device._id.toString(),
    name: device.name,
    saved: device.saved,
    isMain: device.isMain,
    ip: device.lastIp,
    userAgent: device.userAgent,
    createdAt: device.createdAt.toISOString(),
    lastSeenAt: device.lastSeenAt.toISOString(),
    expiresAt: device.expiresAt.toISOString(),
    current,
  };
}

export function createAuthService(deps: AuthServiceDeps): AuthService {
  const { config, logger, mailer } = deps;
  const clock = deps.now ?? (() => new Date());

  async function createSession(
    userId: Types.ObjectId,
    deviceId: Types.ObjectId | null,
    meta: RequestMeta,
    now: Date,
  ): Promise<{ token: string; expiresAt: Date }> {
    const token = generateToken();
    const ttl = deviceId ? SAVED_SESSION_TTL_MS : SESSION_TTL_MS;
    const expiresAt = new Date(now.getTime() + ttl);
    await SessionModel.create({
      userId,
      deviceId,
      tokenHash: sha256Hex(token),
      userAgent: meta.userAgent,
      ip: meta.ip,
      createdAt: now,
      lastSeenAt: now,
      expiresAt,
      revokedAt: null,
    });
    return { token, expiresAt };
  }

  async function sendOtpOrFail(
    user: UserDoc,
    code: string,
    deviceLabel: string,
    onFailure: () => Promise<void>,
  ): Promise<void> {
    try {
      await mailer.sendOtp({
        to: user.email,
        code,
        expiresInMinutes: Math.round(CHALLENGE_TTL_MS / 60_000),
        deviceLabel,
      });
    } catch (err) {
      logger.error({ err }, 'Failed to send OTP verification email');
      await onFailure().catch(() => undefined);
      throw new AppError(
        503,
        'EMAIL_DELIVERY_FAILED',
        'Could not send verification email. Please try again later.',
      );
    }
  }

  async function issueChallenge(user: UserDoc, meta: RequestMeta, now: Date) {
    const challengeId = new mongoose.Types.ObjectId();
    const code = generateOtpCode();
    const deviceLabel = deriveDeviceLabel(meta.userAgent);
    const expiresAt = new Date(now.getTime() + CHALLENGE_TTL_MS);

    await LoginChallengeModel.create({
      _id: challengeId,
      userId: user._id,
      purpose: 'login',
      deviceLabel,
      userAgent: meta.userAgent,
      ip: meta.ip,
      codeHash: hashOtp(challengeId.toString(), code, config.authPepper),
      expiresAt,
      lastSentAt: now,
      attempts: 0,
      consumedAt: null,
      createdAt: now,
    });

    await sendOtpOrFail(user, code, deviceLabel, async () => {
      await LoginChallengeModel.deleteOne({ _id: challengeId });
    });

    return { challengeId };
  }

  async function maybeSendWelcome(user: UserDoc, now: Date): Promise<void> {
    if (user.welcomeEmailSentAt) return;
    try {
      await mailer.sendWelcome({ to: user.email });
      const updated = await UserModel.findOneAndUpdate(
        { _id: user._id, welcomeEmailSentAt: null },
        { $set: { welcomeEmailSentAt: now } },
        { returnDocument: 'after' },
      );
      user.welcomeEmailSentAt = updated?.welcomeEmailSentAt ?? now;
    } catch (err) {
      logger.warn({ err }, 'Failed to send welcome email');
    }
  }

  async function sendNewDeviceAlert(
    user: UserDoc,
    deviceName: string,
    ip: string,
    now: Date,
  ): Promise<void> {
    try {
      await mailer.sendNewDeviceAlert({
        to: user.email,
        deviceName,
        ip,
        time: now.toISOString(),
      });
    } catch (err) {
      logger.warn({ err }, 'Failed to send new-device alert email');
    }
  }

  return {
    async login(input: LoginInput): Promise<LoginResult> {
      const now = clock();
      const email = input.email.trim().toLowerCase();
      const user = await UserModel.findOne({ email });
      if (!user) {
        throw new AppError(401, 'INVALID_CREDENTIALS', INVALID_CREDENTIALS_MESSAGE);
      }
      const passwordOk = await verifyPassword(user.passwordHash, input.password);
      if (!passwordOk) {
        throw new AppError(401, 'INVALID_CREDENTIALS', INVALID_CREDENTIALS_MESSAGE);
      }

      let savedDevice: HydratedDocument<DeviceDoc> | null = null;
      if (input.deviceToken) {
        savedDevice = await DeviceModel.findOne({
          userId: user._id,
          tokenHash: sha256Hex(input.deviceToken),
          saved: true,
          revokedAt: null,
          expiresAt: { $gt: now },
        });
      }

      if (savedDevice) {
        const otherActive = await SessionModel.countDocuments({
          userId: user._id,
          revokedAt: null,
          expiresAt: { $gt: now },
          deviceId: { $ne: savedDevice._id },
        });
        if (otherActive >= MAX_ACTIVE_SESSIONS) {
          throw new AppError(403, 'DEVICE_LIMIT_REACHED', DEVICE_LIMIT_MESSAGE);
        }

        await SessionModel.updateMany(
          { userId: user._id, deviceId: savedDevice._id, revokedAt: null },
          { $set: { revokedAt: now } },
        );

        const session = await createSession(user._id, savedDevice._id, input, now);
        savedDevice.lastIp = input.ip;
        if (input.userAgent) savedDevice.userAgent = input.userAgent;
        savedDevice.lastSeenAt = now;
        savedDevice.expiresAt = new Date(now.getTime() + DEVICE_TTL_MS);
        await savedDevice.save();
        await maybeSendWelcome(user, now);

        return {
          status: 'authenticated',
          sessionToken: session.token,
          sessionExpiresAt: session.expiresAt,
          deviceToken: input.deviceToken,
          deviceExpiresAt: savedDevice.expiresAt,
        };
      }

      const activeSessions = await SessionModel.countDocuments({
        userId: user._id,
        revokedAt: null,
        expiresAt: { $gt: now },
      });
      if (activeSessions >= MAX_ACTIVE_SESSIONS) {
        throw new AppError(403, 'DEVICE_LIMIT_REACHED', DEVICE_LIMIT_MESSAGE);
      }

      const { challengeId } = await issueChallenge(user, input, now);
      return { status: 'verification_required', challengeId: challengeId.toString() };
    },

    async verify(input: VerifyInput): Promise<VerifyResult> {
      const now = clock();
      const challengeOid = toObjectId(input.challengeId);
      const challenge = challengeOid ? await LoginChallengeModel.findById(challengeOid) : null;
      if (
        !challenge ||
        challenge.purpose !== 'login' ||
        challenge.consumedAt ||
        challenge.expiresAt <= now
      ) {
        throw new AppError(400, 'INVALID_CODE', INVALID_CODE_MESSAGE);
      }
      if (challenge.attempts >= OTP_MAX_ATTEMPTS) {
        throw new AppError(
          429,
          'TOO_MANY_ATTEMPTS',
          'Too many incorrect codes. Please request a new code.',
        );
      }

      const expectedHash = hashOtp(challenge._id.toString(), input.code, config.authPepper);
      if (!safeEqualHex(expectedHash, challenge.codeHash)) {
        const updated = await LoginChallengeModel.findOneAndUpdate(
          { _id: challenge._id, consumedAt: null },
          { $inc: { attempts: 1 } },
          { returnDocument: 'after' },
        );
        const attempts = updated?.attempts ?? OTP_MAX_ATTEMPTS;
        const attemptsRemaining = Math.max(0, OTP_MAX_ATTEMPTS - attempts);
        throw new AppError(
          400,
          'INVALID_CODE',
          attemptsRemaining > 0
            ? INVALID_CODE_MESSAGE
            : 'Too many incorrect codes. Please request a new code.',
          { attemptsRemaining },
        );
      }

      const user = await UserModel.findById(challenge.userId);
      if (!user) {
        throw new AppError(400, 'INVALID_CODE', INVALID_CODE_MESSAGE);
      }

      const activeSessions = await SessionModel.countDocuments({
        userId: user._id,
        revokedAt: null,
        expiresAt: { $gt: now },
      });
      if (activeSessions >= MAX_ACTIVE_SESSIONS) {
        throw new AppError(403, 'DEVICE_LIMIT_REACHED', DEVICE_LIMIT_MESSAGE);
      }

      if (input.saveDevice) {
        const savedCount = await DeviceModel.countDocuments({
          userId: user._id,
          saved: true,
          revokedAt: null,
          expiresAt: { $gt: now },
        });
        if (savedCount >= MAX_SAVED_DEVICES) {
          throw new AppError(403, 'DEVICE_LIMIT_REACHED', SAVED_DEVICE_LIMIT_MESSAGE);
        }
      }

      const existingDeviceCount = await DeviceModel.countDocuments({ userId: user._id });
      const hasPriorSession =
        existingDeviceCount > 0 || (await SessionModel.exists({ userId: user._id })) !== null;

      const consumed = await LoginChallengeModel.findOneAndUpdate(
        {
          _id: challenge._id,
          purpose: 'login',
          consumedAt: null,
          expiresAt: { $gt: now },
          attempts: { $lt: OTP_MAX_ATTEMPTS },
        },
        { $set: { consumedAt: now } },
        { returnDocument: 'after' },
      );
      if (!consumed) {
        throw new AppError(400, 'INVALID_CODE', INVALID_CODE_MESSAGE);
      }

      let device: DeviceDoc | null = null;
      let deviceToken: string | undefined;
      const deviceExpiresAt = new Date(now.getTime() + DEVICE_TTL_MS);
      if (input.saveDevice) {
        deviceToken = generateToken();
        device = await DeviceModel.create({
          userId: user._id,
          name: challenge.deviceLabel,
          userAgent: input.userAgent || challenge.userAgent,
          lastIp: input.ip,
          tokenHash: sha256Hex(deviceToken),
          saved: true,
          isMain: existingDeviceCount === 0,
          createdAt: now,
          lastSeenAt: now,
          expiresAt: deviceExpiresAt,
          revokedAt: null,
        });
      }

      const session = await createSession(user._id, device?._id ?? null, input, now);
      await maybeSendWelcome(user, now);

      // Alert on new-device logins, except the first device (auto-main) and
      // devices the user explicitly selected as main from Settings.
      const isFirstDevice = device ? device.isMain : !hasPriorSession;
      if (!isFirstDevice) {
        const deviceName = device
          ? device.name
          : deriveDeviceLabel(input.userAgent || challenge.userAgent);
        await sendNewDeviceAlert(user, deviceName, input.ip, now);
      }

      return {
        sessionToken: session.token,
        sessionExpiresAt: session.expiresAt,
        ...(deviceToken !== undefined ? { deviceToken, deviceExpiresAt } : {}),
      };
    },

    async resend(input: { challengeId: string }): Promise<void> {
      const now = clock();
      const challengeOid = toObjectId(input.challengeId);
      const challenge = challengeOid ? await LoginChallengeModel.findById(challengeOid) : null;
      if (
        !challenge ||
        challenge.purpose !== 'login' ||
        challenge.consumedAt ||
        challenge.expiresAt <= now
      ) {
        throw new AppError(
          400,
          'INVALID_CHALLENGE',
          'Verification session expired. Please sign in again.',
        );
      }

      const elapsedMs = now.getTime() - challenge.lastSentAt.getTime();
      if (elapsedMs < OTP_RESEND_COOLDOWN_MS) {
        const retryAfterSeconds = Math.ceil((OTP_RESEND_COOLDOWN_MS - elapsedMs) / 1000);
        throw new AppError(
          429,
          'RATE_LIMITED',
          `Please wait ${retryAfterSeconds}s before requesting another code.`,
          { retryAfterSeconds },
        );
      }

      const user = await UserModel.findById(challenge.userId);
      if (!user) {
        throw new AppError(
          400,
          'INVALID_CHALLENGE',
          'Verification session expired. Please sign in again.',
        );
      }

      const code = generateOtpCode();
      challenge.codeHash = hashOtp(challenge._id.toString(), code, config.authPepper);
      challenge.expiresAt = new Date(now.getTime() + CHALLENGE_TTL_MS);
      challenge.lastSentAt = now;
      challenge.attempts = 0;
      await challenge.save();

      await sendOtpOrFail(user, code, challenge.deviceLabel, async () => {
        await LoginChallengeModel.deleteOne({ _id: challenge._id });
      });
    },

    async forgotPassword(input: ForgotPasswordInput): Promise<void> {
      const now = clock();
      const email = input.email.trim().toLowerCase();
      const user = await UserModel.findOne({ email });
      if (!user) return;

      const recent = await LoginChallengeModel.findOne({
        userId: user._id,
        purpose: 'password_reset',
        consumedAt: null,
        expiresAt: { $gt: now },
      }).sort({ createdAt: -1 });
      if (recent && now.getTime() - recent.lastSentAt.getTime() < OTP_RESEND_COOLDOWN_MS) {
        return;
      }

      await LoginChallengeModel.deleteMany({
        userId: user._id,
        purpose: 'password_reset',
        consumedAt: null,
      });

      const challengeId = new mongoose.Types.ObjectId();
      const code = generateOtpCode();
      const expiresAt = new Date(now.getTime() + CHALLENGE_TTL_MS);
      await LoginChallengeModel.create({
        _id: challengeId,
        userId: user._id,
        purpose: 'password_reset',
        deviceLabel: deriveDeviceLabel(input.userAgent ?? ''),
        userAgent: input.userAgent ?? '',
        ip: input.ip ?? '',
        codeHash: hashOtp(challengeId.toString(), code, config.authPepper),
        expiresAt,
        lastSentAt: now,
        attempts: 0,
        consumedAt: null,
        createdAt: now,
      });

      try {
        await mailer.sendPasswordReset({
          to: user.email,
          code,
          expiresInMinutes: Math.round(CHALLENGE_TTL_MS / 60_000),
        });
      } catch (err) {
        logger.error({ err }, 'Failed to send password reset email');
        await LoginChallengeModel.deleteOne({ _id: challengeId }).catch(() => undefined);
        throw new AppError(
          503,
          'EMAIL_DELIVERY_FAILED',
          'Could not send password reset email. Please try again later.',
        );
      }
    },

    async resetPassword(input: ResetPasswordInput): Promise<void> {
      const now = clock();
      const email = input.email.trim().toLowerCase();
      const user = await UserModel.findOne({ email });
      if (!user) {
        throw new AppError(400, 'INVALID_CODE', INVALID_RESET_CODE_MESSAGE);
      }

      const challenge = await LoginChallengeModel.findOne({
        userId: user._id,
        purpose: 'password_reset',
        consumedAt: null,
        expiresAt: { $gt: now },
      }).sort({ createdAt: -1 });
      if (!challenge) {
        throw new AppError(400, 'INVALID_CODE', INVALID_RESET_CODE_MESSAGE);
      }
      if (challenge.attempts >= OTP_MAX_ATTEMPTS) {
        throw new AppError(
          429,
          'TOO_MANY_ATTEMPTS',
          'Too many incorrect codes. Please request a new code.',
        );
      }

      const expected = hashOtp(challenge._id.toString(), input.code, config.authPepper);
      if (!safeEqualHex(expected, challenge.codeHash)) {
        const updated = await LoginChallengeModel.findOneAndUpdate(
          { _id: challenge._id, consumedAt: null },
          { $inc: { attempts: 1 } },
          { returnDocument: 'after' },
        );
        const attempts = updated?.attempts ?? OTP_MAX_ATTEMPTS;
        const attemptsRemaining = Math.max(0, OTP_MAX_ATTEMPTS - attempts);
        throw new AppError(
          400,
          'INVALID_CODE',
          attemptsRemaining > 0
            ? INVALID_RESET_CODE_MESSAGE
            : 'Too many incorrect codes. Please request a new code.',
          { attemptsRemaining },
        );
      }

      const passwordHash = await hashPassword(input.newPassword);
      const consumed = await LoginChallengeModel.findOneAndUpdate(
        {
          _id: challenge._id,
          purpose: 'password_reset',
          consumedAt: null,
          expiresAt: { $gt: now },
          attempts: { $lt: OTP_MAX_ATTEMPTS },
        },
        { $set: { consumedAt: now } },
        { returnDocument: 'after' },
      );
      if (!consumed) {
        throw new AppError(400, 'INVALID_CODE', INVALID_RESET_CODE_MESSAGE);
      }

      user.passwordHash = passwordHash;
      user.passwordChangedAt = now;
      await user.save();

      await Promise.all([
        SessionModel.updateMany(
          { userId: user._id, revokedAt: null },
          { $set: { revokedAt: now } },
        ),
        DeviceModel.updateMany(
          { userId: user._id, revokedAt: null },
          { $set: { revokedAt: now } },
        ),
        LoginChallengeModel.deleteMany({
          userId: user._id,
          purpose: 'password_reset',
        }),
      ]);
    },

    async authenticate(sessionToken?: string): Promise<AuthContext> {
      const now = clock();
      if (!sessionToken) {
        throw new AppError(401, 'UNAUTHENTICATED', AUTH_REQUIRED_MESSAGE);
      }
      const session = await SessionModel.findOne({
        tokenHash: sha256Hex(sessionToken),
        revokedAt: null,
        expiresAt: { $gt: now },
      });
      if (!session) {
        throw new AppError(401, 'UNAUTHENTICATED', AUTH_REQUIRED_MESSAGE);
      }
      const user = await UserModel.findById(session.userId);
      if (!user) {
        throw new AppError(401, 'UNAUTHENTICATED', AUTH_REQUIRED_MESSAGE);
      }

      let device: DeviceDoc | undefined;
      if (session.deviceId) {
        const foundDevice = await DeviceModel.findOne({
          _id: session.deviceId,
          userId: user._id,
          revokedAt: null,
          expiresAt: { $gt: now },
        });
        if (!foundDevice) {
          session.revokedAt = now;
          await session.save();
          throw new AppError(401, 'UNAUTHENTICATED', AUTH_REQUIRED_MESSAGE);
        }
        foundDevice.lastSeenAt = now;
        foundDevice.expiresAt = new Date(now.getTime() + DEVICE_TTL_MS);
        await foundDevice.save();
        device = foundDevice;
      }

      session.lastSeenAt = now;
      if (device) {
        session.expiresAt = new Date(now.getTime() + SAVED_SESSION_TTL_MS);
      }
      await session.save();

      return { user, session, ...(device ? { device } : {}) };
    },

    async isSessionActive(sessionId: Types.ObjectId): Promise<boolean> {
      const active = await SessionModel.exists({
        _id: sessionId,
        revokedAt: null,
        expiresAt: { $gt: clock() },
      });
      return active !== null;
    },

    async logout(userId: Types.ObjectId, sessionId: Types.ObjectId): Promise<void> {
      await SessionModel.updateOne(
        { _id: sessionId, userId, revokedAt: null },
        { $set: { revokedAt: clock() } },
      );
    },

    async changePassword(
      userId: Types.ObjectId,
      sessionId: Types.ObjectId,
      currentPassword: string,
      newPassword: string,
    ): Promise<ChangePasswordResult> {
      const now = clock();
      const user = await UserModel.findById(userId);
      if (!user) {
        throw new AppError(401, 'UNAUTHENTICATED', AUTH_REQUIRED_MESSAGE);
      }
      const currentOk = await verifyPassword(user.passwordHash, currentPassword);
      if (!currentOk) {
        throw new AppError(400, 'INVALID_CURRENT_PASSWORD', 'Current password is incorrect');
      }

      const session = await SessionModel.findOne({
        _id: sessionId,
        userId,
        revokedAt: null,
        expiresAt: { $gt: now },
      });
      if (!session) {
        throw new AppError(401, 'UNAUTHENTICATED', AUTH_REQUIRED_MESSAGE);
      }

      user.passwordHash = await hashPassword(newPassword);
      user.passwordChangedAt = now;
      await user.save();

      const token = generateToken();
      const ttl = session.deviceId ? SAVED_SESSION_TTL_MS : SESSION_TTL_MS;
      session.tokenHash = sha256Hex(token);
      session.lastSeenAt = now;
      session.expiresAt = new Date(now.getTime() + ttl);
      await session.save();

      await SessionModel.updateMany(
        { userId, _id: { $ne: session._id }, revokedAt: null },
        { $set: { revokedAt: now } },
      );

      return { sessionToken: token, sessionExpiresAt: session.expiresAt };
    },

    async listSessions(
      userId: Types.ObjectId,
      currentSessionId: string,
    ): Promise<SessionsOverview> {
      const now = clock();
      const [sessions, devices] = await Promise.all([
        SessionModel.find({ userId, revokedAt: null, expiresAt: { $gt: now } }).sort({
          createdAt: -1,
        }),
        DeviceModel.find({
          userId,
          saved: true,
          revokedAt: null,
          expiresAt: { $gt: now },
        }).sort({ createdAt: -1 }),
      ]);

      const deviceById = new Map(devices.map((device) => [device._id.toString(), device]));
      const currentSession = sessions.find((s) => s._id.toString() === currentSessionId);
      const currentDeviceId = currentSession?.deviceId?.toString() ?? null;

      const sessionDtos = sessions.map((session) => {
        const device = session.deviceId
          ? deviceById.get(session.deviceId.toString())
          : undefined;
        const deviceName = device ? device.name : deriveDeviceLabel(session.userAgent);
        return toSessionDTO(session, currentSessionId, deviceName);
      });

      const deviceDtos = devices.map((device) =>
        toDeviceDTO(device, device._id.toString() === currentDeviceId),
      );

      return { sessions: sessionDtos, devices: deviceDtos };
    },

    async revokeSession(userId: Types.ObjectId, sessionId: string): Promise<void> {
      const oid = toObjectId(sessionId);
      const now = clock();
      const revoked = oid
        ? await SessionModel.findOneAndUpdate(
            { _id: oid, userId, revokedAt: null, expiresAt: { $gt: now } },
            { $set: { revokedAt: now } },
            { returnDocument: 'after' },
          )
        : null;
      if (!revoked) {
        throw new AppError(404, 'SESSION_NOT_FOUND', 'Session not found');
      }
    },

    async revokeOtherSessions(
      userId: Types.ObjectId,
      currentSessionId: Types.ObjectId,
    ): Promise<number> {
      const result = await SessionModel.updateMany(
        { userId, _id: { $ne: currentSessionId }, revokedAt: null },
        { $set: { revokedAt: clock() } },
      );
      return result.modifiedCount;
    },

    async revokeDevice(userId: Types.ObjectId, deviceId: string): Promise<RevokeDeviceResult> {
      const oid = toObjectId(deviceId);
      const now = clock();
      const device = oid
        ? await DeviceModel.findOneAndUpdate(
            { _id: oid, userId, revokedAt: null },
            { $set: { revokedAt: now } },
            { returnDocument: 'after' },
          )
        : null;
      if (!device) {
        throw new AppError(404, 'DEVICE_NOT_FOUND', 'Device not found');
      }
      const result = await SessionModel.updateMany(
        { userId, deviceId: device._id, revokedAt: null },
        { $set: { revokedAt: now } },
      );
      return { revokedSessions: result.modifiedCount };
    },

    async updateDevice(
      userId: Types.ObjectId,
      deviceId: string,
      updates: DeviceUpdateInput,
      isCurrent: boolean,
    ): Promise<DeviceDTO> {
      const oid = toObjectId(deviceId);
      const now = clock();
      const existing = oid
        ? await DeviceModel.findOne({
            _id: oid,
            userId,
            revokedAt: null,
            expiresAt: { $gt: now },
          })
        : null;
      if (!existing) {
        throw new AppError(404, 'DEVICE_NOT_FOUND', 'Device not found');
      }

      const set: Record<string, unknown> = {};
      if (updates.name !== undefined) set.name = updates.name;
      if (updates.isMain !== undefined) set.isMain = updates.isMain;

      if (updates.isMain === true) {
        await DeviceModel.updateMany(
          { userId, _id: { $ne: existing._id }, isMain: true },
          { $set: { isMain: false } },
        );
      }

      const device =
        Object.keys(set).length > 0
          ? await DeviceModel.findOneAndUpdate(
              { _id: existing._id, userId, revokedAt: null, expiresAt: { $gt: now } },
              { $set: set },
              { returnDocument: 'after' },
            )
          : existing;
      if (!device) {
        throw new AppError(404, 'DEVICE_NOT_FOUND', 'Device not found');
      }
      return toDeviceDTO(device, isCurrent);
    },
  };
}
