import { spawn, type ChildProcess } from 'node:child_process';
import fs from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import type { Express } from 'express';
import mongoose from 'mongoose';
import { createApp } from '../../src/app.js';
import { loadConfig, type AppConfig } from '../../src/config/env.js';
import { connectDb } from '../../src/db/mongo.js';
import type { AuthRateLimits } from '../../src/services/auth/rateLimit.js';
import type { JobQueue } from '../../src/services/jobs/jobQueue.js';
import type { ImportRateLimits } from '../../src/services/media/rateLimit.js';
import { ensureStorageDirs } from '../../src/utils/filesystem.js';
import { createCaptureMailer, type CaptureMailer } from './captureMailer.js';
import { validEnv } from './env.js';

interface MongodHandle {
  proc: ChildProcess;
  port: number;
  dbPath: string;
}

export interface TestContext {
  app: Express;
  config: AppConfig;
  mailer: CaptureMailer;
  jobQueue: JobQueue;
  close: () => Promise<void>;
}

export interface TestContextOptions {
  authRateLimits?: Partial<AuthRateLimits>;
  importRateLimits?: Partial<ImportRateLimits>;
  searchRateLimits?: Partial<ImportRateLimits>;
  storageActionRateLimits?: Partial<ImportRateLimits>;
  settingsUpdateRateLimits?: Partial<ImportRateLimits>;
  sseSessionCheckMs?: number;
  beforeAppStart?: (config: AppConfig) => Promise<void> | void;
}

const TEST_IMPORT_RATE_LIMIT_DEFAULTS: ImportRateLimits = {
  windowMs: 15 * 60 * 1000,
  max: 10_000,
};

const TEST_SEARCH_RATE_LIMIT_DEFAULTS: ImportRateLimits = {
  windowMs: 15 * 60 * 1000,
  max: 10_000,
};

const TEST_STORAGE_ACTION_RATE_LIMIT_DEFAULTS: ImportRateLimits = {
  windowMs: 15 * 60 * 1000,
  max: 10_000,
};

const TEST_SETTINGS_UPDATE_RATE_LIMIT_DEFAULTS: ImportRateLimits = {
  windowMs: 15 * 60 * 1000,
  max: 10_000,
};

const TEST_RATE_LIMIT_DEFAULTS: AuthRateLimits = {
  windowMs: 15 * 60 * 1000,
  loginPerIp: 10_000,
  loginPerAccount: 10_000,
  verify: 10_000,
  resendWindowMs: 60 * 60 * 1000,
  resend: 10_000,
  forgotPasswordPerIp: 10_000,
  forgotPasswordPerAccount: 10_000,
  resetPassword: 10_000,
};

function getFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (address && typeof address === 'object') {
        const { port } = address;
        server.close(() => resolve(port));
      } else {
        server.close(() => reject(new Error('Could not determine a free port')));
      }
    });
  });
}

function waitForPort(port: number, proc: ChildProcess, timeoutMs = 15_000): Promise<void> {
  return new Promise((resolve, reject) => {
    const deadline = Date.now() + timeoutMs;
    let stderr = '';
    let settled = false;

    const onData = (chunk: Buffer): void => {
      stderr += chunk.toString();
    };
    const cleanup = (): void => {
      proc.stderr?.off('data', onData);
      proc.off('exit', onExit);
      proc.off('error', onError);
    };
    const finish = (err?: Error): void => {
      if (settled) return;
      settled = true;
      cleanup();
      if (err) reject(err);
      else resolve();
    };
    const onExit = (code: number | null): void => {
      finish(new Error(`mongod exited early (code ${String(code)}): ${stderr}`));
    };
    const onError = (err: Error): void => {
      finish(new Error(`failed to spawn mongod: ${err.message}`));
    };

    proc.stderr?.on('data', onData);
    proc.once('exit', onExit);
    proc.once('error', onError);

    const attempt = (): void => {
      if (settled) return;
      const socket = net.connect({ host: '127.0.0.1', port });
      socket.once('connect', () => {
        socket.destroy();
        finish();
      });
      socket.once('error', () => {
        socket.destroy();
        if (Date.now() > deadline) {
          finish(new Error(`mongod did not start within ${timeoutMs}ms: ${stderr}`));
        } else {
          setTimeout(attempt, 100);
        }
      });
    };
    attempt();
  });
}

async function startMongod(): Promise<MongodHandle> {
  const port = await getFreePort();
  const dbPath = await fs.mkdtemp(path.join(os.tmpdir(), 'ugaaswave-test-mongo-'));
  const binary = process.env.MONGOD_BINARY ?? 'mongod';
  const proc = spawn(
    binary,
    ['--dbpath', dbPath, '--port', String(port), '--bind_ip', '127.0.0.1', '--quiet'],
    { stdio: ['ignore', 'ignore', 'pipe'] },
  );

  try {
    await waitForPort(port, proc);
  } catch (err) {
    proc.kill('SIGKILL');
    await fs.rm(dbPath, { recursive: true, force: true });
    throw err;
  }

  return { proc, port, dbPath };
}

async function stopMongod(handle: MongodHandle): Promise<void> {
  if (handle.proc.exitCode === null) {
    await new Promise<void>((resolve) => {
      const timer = setTimeout(() => {
        handle.proc.kill('SIGKILL');
        resolve();
      }, 5000);
      handle.proc.once('exit', () => {
        clearTimeout(timer);
        resolve();
      });
      handle.proc.kill('SIGTERM');
    });
  }
  await fs.rm(handle.dbPath, { recursive: true, force: true });
}

/**
 * Boots an isolated test environment: a dedicated `mongod` on a free port with
 * a temp dbpath, a temp storage dir, and the Express app connected to it.
 * `close()` drops the test database, disconnects Mongoose, stops mongod, and
 * removes both temp directories.
 */
export async function createTestContext(
  overrides: Record<string, string> = {},
  options: TestContextOptions = {},
): Promise<TestContext> {
  const mongod = await startMongod();
  const storageDir = await fs.mkdtemp(path.join(os.tmpdir(), 'ugaaswave-test-storage-'));
  await ensureStorageDirs(storageDir);

  let config: AppConfig;
  try {
    config = loadConfig(
      validEnv({
        MONGODB_URI: `mongodb://127.0.0.1:${mongod.port}/ugaaswave_test`,
        STORAGE_DIR: storageDir,
        ...overrides,
      }),
    );
    await connectDb(config.mongodbUri);
    await options.beforeAppStart?.(config);
  } catch (err) {
    if (mongoose.connection.readyState !== 0) {
      await mongoose.disconnect().catch(() => undefined);
    }
    await stopMongod(mongod);
    await fs.rm(storageDir, { recursive: true, force: true });
    throw err;
  }

  const mailer = createCaptureMailer();
  const app = createApp(config, {
    mailer,
    authRateLimits: { ...TEST_RATE_LIMIT_DEFAULTS, ...options.authRateLimits },
    importRateLimits: {
      ...TEST_IMPORT_RATE_LIMIT_DEFAULTS,
      ...options.importRateLimits,
    },
    searchRateLimits: {
      ...TEST_SEARCH_RATE_LIMIT_DEFAULTS,
      ...options.searchRateLimits,
    },
    storageActionRateLimits: {
      ...TEST_STORAGE_ACTION_RATE_LIMIT_DEFAULTS,
      ...options.storageActionRateLimits,
    },
    settingsUpdateRateLimits: {
      ...TEST_SETTINGS_UPDATE_RATE_LIMIT_DEFAULTS,
      ...options.settingsUpdateRateLimits,
    },
    ...(options.sseSessionCheckMs !== undefined
      ? { sseSessionCheckMs: options.sseSessionCheckMs }
      : {}),
  });
  const jobQueue = app.locals.jobQueue as JobQueue;
  await jobQueue.ready;

  let closed = false;
  const close = async (): Promise<void> => {
    if (closed) return;
    closed = true;
    await jobQueue.stop().catch(() => undefined);
    try {
      await mongoose.connection.dropDatabase();
    } finally {
      await mongoose.disconnect();
    }
    await stopMongod(mongod);
    await fs.rm(storageDir, { recursive: true, force: true });
  };

  return { app, config, mailer, jobQueue, close };
}
