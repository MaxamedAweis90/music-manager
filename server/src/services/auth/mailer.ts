import nodemailer from 'nodemailer';
import type { Logger } from 'pino';
import type { AppConfig } from '../../config/env.js';

export interface OtpMailInput {
  to: string;
  code: string;
  expiresInMinutes: number;
  deviceLabel: string;
}

export interface PasswordResetMailInput {
  to: string;
  code: string;
  expiresInMinutes: number;
}

export interface WelcomeMailInput {
  to: string;
}

export interface NewDeviceAlertMailInput {
  to: string;
  deviceName: string;
  ip: string;
  time: string;
}

export interface Mailer {
  sendOtp(input: OtpMailInput): Promise<void>;
  sendPasswordReset(input: PasswordResetMailInput): Promise<void>;
  sendWelcome(input: WelcomeMailInput): Promise<void>;
  sendNewDeviceAlert(input: NewDeviceAlertMailInput): Promise<void>;
}

function attemptLine(ip: string): string {
  return ip ? `IP address: ${ip}` : 'IP address: unknown';
}

export function createDefaultMailer(config: AppConfig, logger: Logger): Mailer {
  if (config.smtp.transport === 'json') {
    return {
      async sendOtp(input: OtpMailInput): Promise<void> {
        logger.info(
          {
            to: input.to,
            deviceLabel: input.deviceLabel,
            subject: 'UgaasWave verification code',
            code: input.code,
            expiresInMinutes: input.expiresInMinutes,
          },
          '[dev-only] outgoing verification email (MAIL_TRANSPORT=json)',
        );
      },
      async sendPasswordReset(input: PasswordResetMailInput): Promise<void> {
        logger.info(
          {
            to: input.to,
            subject: 'Reset your UgaasWave password',
            code: input.code,
            expiresInMinutes: input.expiresInMinutes,
          },
          '[dev-only] outgoing password reset email (MAIL_TRANSPORT=json)',
        );
      },
      async sendWelcome(input: WelcomeMailInput): Promise<void> {
        logger.info(
          { to: input.to, subject: 'Welcome to UgaasWave' },
          '[dev-only] outgoing welcome email (MAIL_TRANSPORT=json)',
        );
      },
      async sendNewDeviceAlert(input: NewDeviceAlertMailInput): Promise<void> {
        logger.info(
          {
            to: input.to,
            subject: 'New device signed in to UgaasWave',
            deviceName: input.deviceName,
            ip: input.ip,
            time: input.time,
          },
          '[dev-only] outgoing new-device alert email (MAIL_TRANSPORT=json)',
        );
      },
    };
  }

  const transporter = nodemailer.createTransport({
    host: config.smtp.host,
    port: config.smtp.port,
    secure: config.smtp.secure,
    auth: { user: config.smtp.user, pass: config.smtp.pass },
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
  });

  async function send(to: string, subject: string, text: string): Promise<void> {
    await transporter.sendMail({
      from: config.smtp.from,
      to,
      subject,
      text,
    });
  }

  return {
    async sendOtp(input: OtpMailInput): Promise<void> {
      const text = [
        'UgaasWave sign-in verification',
        '',
        `Your verification code is: ${input.code}`,
        '',
        `It expires in ${input.expiresInMinutes} minutes.`,
        `Requested from device: ${input.deviceLabel}`,
        '',
        'If you did not try to sign in, you can ignore this email.',
      ].join('\n');
      await send(input.to, 'UgaasWave verification code', text);
    },

    async sendPasswordReset(input: PasswordResetMailInput): Promise<void> {
      const text = [
        'UgaasWave password reset',
        '',
        `Your password reset code is: ${input.code}`,
        '',
        `It expires in ${input.expiresInMinutes} minutes.`,
        'If you did not request a password reset, you can ignore this email.',
      ].join('\n');
      await send(input.to, 'Reset your UgaasWave password', text);
    },

    async sendWelcome(input: WelcomeMailInput): Promise<void> {
      const text = [
        'Welcome to UgaasWave!',
        '',
        'Your account is ready. Sign in to import, organize, and stream your music library.',
        '',
        'If you did not create this account, you can ignore this email.',
      ].join('\n');
      await send(input.to, 'Welcome to UgaasWave', text);
    },

    async sendNewDeviceAlert(input: NewDeviceAlertMailInput): Promise<void> {
      const text = [
        'A new device signed in to your UgaasWave account.',
        '',
        `Device: ${input.deviceName}`,
        attemptLine(input.ip),
        `Time (UTC): ${input.time}`,
        '',
        'If this was you, no action is needed.',
        'If not, change your password and revoke the device in Settings immediately.',
      ].join('\n');
      await send(input.to, 'New device signed in to UgaasWave', text);
    },
  };
}
