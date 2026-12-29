import type {
  Mailer,
  NewDeviceAlertMailInput,
  OtpMailInput,
  PasswordResetMailInput,
  WelcomeMailInput,
} from '../../src/services/auth/mailer.js';

export type CapturedMail =
  | { kind: 'otp'; data: OtpMailInput }
  | { kind: 'password_reset'; data: PasswordResetMailInput }
  | { kind: 'welcome'; data: WelcomeMailInput }
  | { kind: 'new_device_alert'; data: NewDeviceAlertMailInput };

export interface CaptureMailer extends Mailer {
  sent: CapturedMail[];
  otp: OtpMailInput[];
  passwordResets: PasswordResetMailInput[];
  welcomes: WelcomeMailInput[];
  deviceAlerts: NewDeviceAlertMailInput[];
  lastOtp(): OtpMailInput | undefined;
  clear(): void;
}

/** In-memory mailer used by tests; never sends real email. */
export function createCaptureMailer(): CaptureMailer {
  const sent: CapturedMail[] = [];
  const otp: OtpMailInput[] = [];
  const passwordResets: PasswordResetMailInput[] = [];
  const welcomes: WelcomeMailInput[] = [];
  const deviceAlerts: NewDeviceAlertMailInput[] = [];

  return {
    sent,
    otp,
    passwordResets,
    welcomes,
    deviceAlerts,
    async sendOtp(input: OtpMailInput): Promise<void> {
      otp.push(input);
      sent.push({ kind: 'otp', data: input });
    },
    async sendPasswordReset(input: PasswordResetMailInput): Promise<void> {
      passwordResets.push(input);
      sent.push({ kind: 'password_reset', data: input });
    },
    async sendWelcome(input: WelcomeMailInput): Promise<void> {
      welcomes.push(input);
      sent.push({ kind: 'welcome', data: input });
    },
    async sendNewDeviceAlert(input: NewDeviceAlertMailInput): Promise<void> {
      deviceAlerts.push(input);
      sent.push({ kind: 'new_device_alert', data: input });
    },
    lastOtp(): OtpMailInput | undefined {
      return otp.at(-1);
    },
    clear(): void {
      sent.length = 0;
      otp.length = 0;
      passwordResets.length = 0;
      welcomes.length = 0;
      deviceAlerts.length = 0;
    },
  };
}
