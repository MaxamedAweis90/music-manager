import type { Logger } from 'pino';
import { describe, expect, it, vi } from 'vitest';
import { loadConfig } from '../src/config/env.js';
import {
  deriveDeviceLabel,
  generateOtpCode,
  generateToken,
  hashOtp,
  hashPassword,
  safeEqualHex,
  sha256Hex,
  verifyPassword,
} from '../src/services/auth/crypto.js';
import { createDefaultMailer } from '../src/services/auth/mailer.js';
import { validEnv } from './helpers/env.js';

describe('auth crypto helpers', () => {
  it('generates opaque random tokens with 256 bits of entropy', () => {
    const a = generateToken();
    const b = generateToken();
    expect(a).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(a).not.toBe(b);
  });

  it('hashes tokens with SHA-256 hex', () => {
    expect(sha256Hex('abc')).toBe(
      'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
    );
    expect(sha256Hex('abc')).toMatch(/^[0-9a-f]{64}$/);
    expect(sha256Hex('goose')).not.toBe(sha256Hex('duck'));
  });

  it('generates 6-digit OTP codes', () => {
    for (let i = 0; i < 25; i += 1) {
      expect(generateOtpCode()).toMatch(/^\d{6}$/);
    }
  });

  it('hashes OTP codes with a keyed HMAC bound to the challenge id', () => {
    const pepper = 'pepper-0123456789abcdef0123456789abcdef';
    const base = hashOtp('challenge-a', '123456', pepper);
    expect(base).toMatch(/^[0-9a-f]{64}$/);
    expect(hashOtp('challenge-a', '123456', pepper)).toBe(base);
    expect(hashOtp('challenge-b', '123456', pepper)).not.toBe(base);
    expect(hashOtp('challenge-a', '654321', pepper)).not.toBe(base);
    expect(hashOtp('challenge-a', '123456', `${pepper}-other`)).not.toBe(base);
    expect(base).not.toBe(sha256Hex('123456'));
  });

  it('compares hex strings without throwing on malformed input', () => {
    const a = sha256Hex('same');
    const b = sha256Hex('same');
    const c = sha256Hex('different');
    expect(safeEqualHex(a, b)).toBe(true);
    expect(safeEqualHex(a, c)).toBe(false);
    expect(safeEqualHex(a, 'not-hex')).toBe(false);
    expect(safeEqualHex('', '')).toBe(false);
    expect(safeEqualHex(a, a.slice(0, 32))).toBe(false);
  });

  it('hashes passwords with Argon2id and verifies them', async () => {
    const hash = await hashPassword('correct horse battery staple');
    expect(hash.startsWith('$argon2id$')).toBe(true);
    expect(hash).not.toContain('correct horse');
    expect(await verifyPassword(hash, 'correct horse battery staple')).toBe(true);
    expect(await verifyPassword(hash, 'wrong password')).toBe(false);
    expect(await verifyPassword('not-a-hash', 'anything')).toBe(false);
  });

  it('derives readable device labels from user agents', () => {
    expect(
      deriveDeviceLabel(
        'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/130.0 Safari/537.36',
      ),
    ).toBe('Chrome on Linux');
    expect(
      deriveDeviceLabel('Mozilla/5.0 (Macintosh; Intel Mac OS X 14.0) Firefox/130.0'),
    ).toBe('Firefox on macOS');
    expect(
      deriveDeviceLabel(
        'Mozilla/5.0 (iPhone; CPU iPhone OS 17_0 like Mac OS X) AppleWebKit/605.1.15 Version/17.0 Mobile/15E148 Safari/604.1',
      ),
    ).toBe('Safari on iOS');
    expect(
      deriveDeviceLabel(
        'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 Chrome/130.0 Safari/537.36 Edg/130.0',
      ),
    ).toBe('Edge on Windows');
    expect(deriveDeviceLabel('Mozilla/5.0 (Linux; Android 14) Chrome/130.0 Mobile Safari/537.36')).toBe(
      'Chrome on Android',
    );
    expect(deriveDeviceLabel('curl/8.0')).toBe('Unknown device');
    expect(deriveDeviceLabel('')).toBe('Unknown device');
  });
});

describe('mailer transports', () => {
  it('json transport logs the OTP email for local development', async () => {
    const config = loadConfig(validEnv({ MAIL_TRANSPORT: 'json' }));
    const info = vi.fn();
    const logger = { info } as unknown as Logger;
    const mailer = createDefaultMailer(config, logger);

    await mailer.sendOtp({
      to: 'owner@example.com',
      code: '123456',
      expiresInMinutes: 10,
      deviceLabel: 'Chrome on Linux',
    });

    expect(info).toHaveBeenCalledTimes(1);
    const [payload, message] = info.mock.calls[0] as [Record<string, unknown>, string];
    expect(payload.code).toBe('123456');
    expect(payload.to).toBe('owner@example.com');
    expect(message).toMatch(/dev-only/i);
  });

  it('json transport logs password reset, welcome, and new-device alert emails', async () => {
    const config = loadConfig(validEnv({ MAIL_TRANSPORT: 'json' }));
    const info = vi.fn();
    const logger = { info } as unknown as Logger;
    const mailer = createDefaultMailer(config, logger);

    await mailer.sendPasswordReset({
      to: 'owner@example.com',
      code: '654321',
      expiresInMinutes: 10,
    });
    await mailer.sendWelcome({ to: 'owner@example.com' });
    await mailer.sendNewDeviceAlert({
      to: 'owner@example.com',
      deviceName: 'Chrome on Linux',
      ip: '127.0.0.1',
      time: '2026-01-01T00:00:00.000Z',
    });

    expect(info).toHaveBeenCalledTimes(3);
    const resetPayload = info.mock.calls[0]?.[0] as Record<string, unknown>;
    expect(resetPayload.code).toBe('654321');
    expect(resetPayload.subject).toBe('Reset your UgaasWave password');

    const welcomePayload = info.mock.calls[1]?.[0] as Record<string, unknown>;
    expect(welcomePayload.to).toBe('owner@example.com');
    expect(welcomePayload.subject).toBe('Welcome to UgaasWave');
    expect(welcomePayload.code).toBeUndefined();

    const alertPayload = info.mock.calls[2]?.[0] as Record<string, unknown>;
    expect(alertPayload.subject).toBe('New device signed in to UgaasWave');
    expect(alertPayload.deviceName).toBe('Chrome on Linux');
    expect(alertPayload.ip).toBe('127.0.0.1');
    expect(alertPayload.time).toBe('2026-01-01T00:00:00.000Z');
  });

  it('json transport includes the expiry and device label', async () => {
    const config = loadConfig(validEnv({ MAIL_TRANSPORT: 'json' }));
    const info = vi.fn();
    const logger = { info } as unknown as Logger;
    const mailer = createDefaultMailer(config, logger);

    await mailer.sendOtp({
      to: 'owner@example.com',
      code: '654321',
      expiresInMinutes: 10,
      deviceLabel: 'Firefox on macOS',
    });

    const [payload] = info.mock.calls[0] as [Record<string, unknown>];
    expect(payload.deviceLabel).toBe('Firefox on macOS');
    expect(payload.expiresInMinutes).toBe(10);
  });
});
