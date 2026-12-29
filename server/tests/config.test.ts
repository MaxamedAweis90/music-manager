import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { ConfigError, loadConfig } from '../src/config/env.js';
import { validEnv } from './helpers/env.js';

function captureConfigError(env: NodeJS.ProcessEnv): ConfigError {
  let caught: unknown;
  try {
    loadConfig(env);
  } catch (err) {
    caught = err;
  }
  expect(caught).toBeInstanceOf(ConfigError);
  return caught as ConfigError;
}

describe('loadConfig', () => {
  it('loads valid env with defaults and resolves storageDir to an absolute path', () => {
    const config = loadConfig(
      validEnv({
        PORT: undefined,
        QUEUE_CONCURRENCY: undefined,
        STORAGE_DIR: '../storage',
        MAIL_TRANSPORT: undefined,
        SMTP_SECURE: undefined,
        LOG_LEVEL: undefined,
        HOST: undefined,
      }),
    );

    expect(config.nodeEnv).toBe('test');
    expect(config.isProduction).toBe(false);
    expect(config.host).toBe('127.0.0.1');
    expect(config.port).toBe(4000);
    expect(config.queueConcurrency).toBe(1);
    expect(config.ytDlpBin).toBe('yt-dlp');
    expect(config.ffmpegBin).toBe('ffmpeg');
    expect(config.ffprobeBin).toBe('ffprobe');
    expect(config.importTimeoutMs).toBe(600_000);
    expect(config.storageDir).toBe(path.resolve(process.cwd(), '../storage'));
    expect(config.smtp.transport).toBe('json');
  });

  it('normalizes emails to lowercase and trims whitespace', () => {
    const config = loadConfig(
      validEnv({
        STARTER_EMAIL: '  Owner@Example.COM ',
        SMTP_USER: '  Owner@Example.COM ',
        MAIL_FROM: '  Owner@Example.COM ',
      }),
    );

    expect(config.starterEmail).toBe('owner@example.com');
    expect(config.smtp.user).toBe('owner@example.com');
    expect(config.smtp.from).toBe('owner@example.com');
  });

  it('parses Gmail SMTP values and transport settings', () => {
    const config = loadConfig(validEnv());

    expect(config.smtp.host).toBe('smtp.gmail.com');
    expect(config.smtp.port).toBe(465);
    expect(config.smtp.secure).toBe(true);
    expect(config.smtp.transport).toBe('json');
    expect(config.cookieSecure).toBe(false);
  });

  it('allows smtp transport in production with an app password', () => {
    const config = loadConfig(
      validEnv({
        NODE_ENV: 'production',
        MAIL_TRANSPORT: 'smtp',
        SMTP_PASS: 'app-password-placeholder',
        LOG_LEVEL: 'info',
      }),
    );

    expect(config.isProduction).toBe(true);
    expect(config.cookieSecure).toBe(true);
    expect(config.smtp.transport).toBe('smtp');
  });

  it.each([
    ['short AUTH_PEPPER', { AUTH_PEPPER: 'too-short' }, 'AUTH_PEPPER'],
    ['invalid STARTER_EMAIL', { STARTER_EMAIL: 'not-an-email' }, 'STARTER_EMAIL'],
    ['non-mongo MONGODB_URI', { MONGODB_URI: 'http://localhost:27017/db' }, 'MONGODB_URI'],
    ['out-of-range PORT', { PORT: '70000' }, 'PORT'],
    ['QUEUE_CONCURRENCY above max', { QUEUE_CONCURRENCY: '3' }, 'QUEUE_CONCURRENCY'],
    ['IMPORT_TIMEOUT_MS below min', { IMPORT_TIMEOUT_MS: '50' }, 'IMPORT_TIMEOUT_MS'],
    ['empty YT_DLP_BIN', { YT_DLP_BIN: '' }, 'YT_DLP_BIN'],
    ['bad SMTP_SECURE', { SMTP_SECURE: 'maybe' }, 'SMTP_SECURE'],
    ['bad MAIL_TRANSPORT', { MAIL_TRANSPORT: 'sendmail' }, 'MAIL_TRANSPORT'],
    [
      'smtp transport without SMTP_PASS',
      { MAIL_TRANSPORT: 'smtp', SMTP_PASS: '' },
      'SMTP_PASS',
    ],
    [
      'production with json mail transport',
      { NODE_ENV: 'production', MAIL_TRANSPORT: 'json' },
      'MAIL_TRANSPORT',
    ],
  ])('throws ConfigError for %s', (_label, overrides, expectedFragment) => {
    const error = captureConfigError(validEnv(overrides));
    expect(error.issues.join('\n')).toContain(expectedFragment);
  });
});
