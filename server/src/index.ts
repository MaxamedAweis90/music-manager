import pino from 'pino';
import { createApp } from './app.js';
import { ConfigError, loadConfig, type AppConfig } from './config/env.js';
import { connectDb, disconnectDb } from './db/mongo.js';
import type { JobQueue } from './services/jobs/jobQueue.js';
import { ensureStorageDirs } from './utils/filesystem.js';
import { loadDotEnvIfPresent } from './utils/env.js';

function loadConfigOrExit(): AppConfig {
  try {
    return loadConfig(process.env);
  } catch (err) {
    if (err instanceof ConfigError) {
      console.error(
        `Invalid environment configuration:\n${err.issues.map((issue) => `  - ${issue}`).join('\n')}`,
      );
    } else {
      console.error('Failed to load configuration:', err);
    }
    process.exit(1);
  }
}

async function main(): Promise<void> {
  loadDotEnvIfPresent();
  const config = loadConfigOrExit();
  const logger = pino({ level: config.logLevel });

  await ensureStorageDirs(config.storageDir);
  await connectDb(config.mongodbUri);

  const app = createApp(config, { logger });
  const jobQueue = app.locals.jobQueue as JobQueue;
  await jobQueue.ready;

  const server = app.listen(config.port, config.host, () => {
    logger.info(
      {
        host: config.host,
        port: config.port,
        nodeEnv: config.nodeEnv,
        queueConcurrency: config.queueConcurrency,
      },
      'UgaasWave API listening',
    );
  });

  let shuttingDown = false;
  const shutdown = (signal: string): void => {
    if (shuttingDown) return;
    shuttingDown = true;
    logger.info({ signal }, 'Shutting down');

    const forceTimer = setTimeout(() => {
      logger.error('Forced shutdown after timeout');
      process.exit(1);
    }, 10_000);
    forceTimer.unref();

    server.close((closeErr) => {
      if (closeErr) {
        logger.error({ err: closeErr }, 'Error closing HTTP server');
      }
      jobQueue
        .stop()
        .catch((queueErr: unknown) => {
          logger.error({ err: queueErr }, 'Error stopping job queue');
        })
        .then(() => disconnectDb())
        .catch((dbErr: unknown) => {
          logger.error({ err: dbErr }, 'Error disconnecting MongoDB');
        })
        .finally(() => {
          clearTimeout(forceTimer);
          process.exit(closeErr ? 1 : 0);
        });
    });
  };

  process.on('SIGINT', () => shutdown('SIGINT'));
  process.on('SIGTERM', () => shutdown('SIGTERM'));
}

main().catch((err: unknown) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
