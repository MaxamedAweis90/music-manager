import path from 'node:path';
import { z } from 'zod';

const emailSchema = z.string().trim().toLowerCase().pipe(z.email());
const logLevels = ['fatal', 'error', 'warn', 'info', 'debug', 'silent'] as const;

export type LogLevel = (typeof logLevels)[number];
export type MailTransport = 'smtp' | 'json';

const envSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    HOST: z.string().trim().min(1).default('127.0.0.1'),
    PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    CLIENT_ORIGIN: z.url().default('http://localhost:5173'),
    MONGODB_URI: z
      .string()
      .trim()
      .refine(
        (value) => value.startsWith('mongodb://') || value.startsWith('mongodb+srv://'),
        'must start with mongodb:// or mongodb+srv://',
      ),
    STORAGE_DIR: z.string().trim().min(1).default('../storage'),
    QUEUE_CONCURRENCY: z.coerce.number().int().min(1).max(2).default(1),
    YT_DLP_BIN: z.string().trim().min(1).default('yt-dlp'),
    FFMPEG_BIN: z.string().trim().min(1).default('ffmpeg'),
    FFPROBE_BIN: z.string().trim().min(1).default('ffprobe'),
    IMPORT_TIMEOUT_MS: z.coerce.number().int().min(100).max(3_600_000).default(600_000),
    YT_DLP_TIMEOUT_MS: z.coerce.number().int().min(100).max(600_000).default(60_000),
    STARTER_EMAIL: emailSchema,
    STARTER_PASSWORD: z.string().max(128).default(''),
    AUTH_PEPPER: z.string().min(32, 'must be at least 32 characters'),
    SMTP_HOST: z.string().trim().min(1).default('smtp.gmail.com'),
    SMTP_PORT: z.coerce.number().int().min(1).max(65535).default(465),
    SMTP_SECURE: z
      .enum(['true', 'false'])
      .default('true')
      .transform((value) => value === 'true'),
    SMTP_USER: emailSchema,
    SMTP_PASS: z.string().default(''),
    MAIL_FROM: emailSchema,
    MAIL_TRANSPORT: z.enum(['smtp', 'json']).default('json'),
    LOG_LEVEL: z.enum(logLevels).default('info'),
  })
  .superRefine((env, ctx) => {
    if (env.MAIL_TRANSPORT === 'smtp' && env.SMTP_PASS.trim() === '') {
      ctx.addIssue({
        code: 'custom',
        path: ['SMTP_PASS'],
        message: 'is required when MAIL_TRANSPORT=smtp',
      });
    }
    if (env.NODE_ENV === 'production' && env.MAIL_TRANSPORT !== 'smtp') {
      ctx.addIssue({
        code: 'custom',
        path: ['MAIL_TRANSPORT'],
        message: 'must be "smtp" in production',
      });
    }
  });

export interface SmtpConfig {
  host: string;
  port: number;
  secure: boolean;
  user: string;
  pass: string;
  from: string;
  transport: MailTransport;
}

export interface AppConfig {
  nodeEnv: 'development' | 'test' | 'production';
  isProduction: boolean;
  host: string;
  port: number;
  clientOrigin: string;
  mongodbUri: string;
  storageDir: string;
  queueConcurrency: number;
  ytDlpBin: string;
  ffmpegBin: string;
  ffprobeBin: string;
  importTimeoutMs: number;
  ytDlpTimeoutMs: number;
  starterEmail: string;
  starterPassword: string;
  authPepper: string;
  smtp: SmtpConfig;
  logLevel: LogLevel;
  cookieSecure: boolean;
}

export class ConfigError extends Error {
  readonly issues: string[];

  constructor(issues: string[]) {
    super(`Invalid environment configuration:\n- ${issues.join('\n- ')}`);
    this.name = 'ConfigError';
    this.issues = issues;
  }
}

export function loadConfig(raw: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = envSchema.safeParse(raw);
  if (!parsed.success) {
    const issues = parsed.error.issues.map(
      (issue) => `${issue.path.join('.') || 'env'}: ${issue.message}`,
    );
    throw new ConfigError(issues);
  }

  const env = parsed.data;
  return {
    nodeEnv: env.NODE_ENV,
    isProduction: env.NODE_ENV === 'production',
    host: env.HOST,
    port: env.PORT,
    clientOrigin: env.CLIENT_ORIGIN,
    mongodbUri: env.MONGODB_URI,
    storageDir: path.resolve(process.cwd(), env.STORAGE_DIR),
    queueConcurrency: env.QUEUE_CONCURRENCY,
    ytDlpBin: env.YT_DLP_BIN,
    ffmpegBin: env.FFMPEG_BIN,
    ffprobeBin: env.FFPROBE_BIN,
    importTimeoutMs: env.IMPORT_TIMEOUT_MS,
    ytDlpTimeoutMs: env.YT_DLP_TIMEOUT_MS,
    starterEmail: env.STARTER_EMAIL,
    starterPassword: env.STARTER_PASSWORD,
    authPepper: env.AUTH_PEPPER,
    smtp: {
      host: env.SMTP_HOST,
      port: env.SMTP_PORT,
      secure: env.SMTP_SECURE,
      user: env.SMTP_USER,
      pass: env.SMTP_PASS,
      from: env.MAIL_FROM,
      transport: env.MAIL_TRANSPORT,
    },
    logLevel: env.LOG_LEVEL,
    cookieSecure: env.NODE_ENV === 'production',
  };
}
