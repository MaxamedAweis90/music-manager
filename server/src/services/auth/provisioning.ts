import type { AppConfig } from '../../config/env.js';
import { DeviceModel } from '../../models/Device.js';
import { LoginChallengeModel } from '../../models/LoginChallenge.js';
import { SessionModel } from '../../models/Session.js';
import { UserModel } from '../../models/User.js';
import { MIN_PASSWORD_LENGTH, hashPassword } from './crypto.js';

export async function provisionStarterUser(config: AppConfig): Promise<{ created: boolean }> {
  const existing = await UserModel.findOne({}).lean();
  if (existing) {
    return { created: false };
  }

  if (config.starterPassword.length < MIN_PASSWORD_LENGTH) {
    throw new Error(
      `STARTER_PASSWORD must be set in server/.env (at least ${MIN_PASSWORD_LENGTH} characters) before running auth:init.`,
    );
  }

  const passwordHash = await hashPassword(config.starterPassword);
  try {
    await UserModel.create({
      email: config.starterEmail,
      passwordHash,
      passwordChangedAt: new Date(),
    });
    return { created: true };
  } catch (err) {
    if ((err as { code?: number }).code === 11000) {
      return { created: false };
    }
    throw err;
  }
}

export async function resetDevices(): Promise<{
  devices: number;
  sessions: number;
  challenges: number;
}> {
  const now = new Date();
  const [devices, sessions, challenges] = await Promise.all([
    DeviceModel.updateMany({ revokedAt: null }, { $set: { revokedAt: now } }),
    SessionModel.updateMany({ revokedAt: null }, { $set: { revokedAt: now } }),
    LoginChallengeModel.deleteMany({}),
  ]);
  return {
    devices: devices.modifiedCount,
    sessions: sessions.modifiedCount,
    challenges: challenges.deletedCount,
  };
}
