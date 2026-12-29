import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import pino, { type Logger } from 'pino';
import type { AppConfig } from './config/env.js';
import { createErrorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { createRequestLogger } from './middleware/requestLogger.js';
import { createHealthRouter } from './routes/health.js';

export interface AppDependencies {
  logger?: Logger;
}

export const API_PREFIX = '/api/v1';
export const JSON_BODY_LIMIT = '100kb';

export function createApp(config: AppConfig, deps: AppDependencies = {}): Express {
  const logger = deps.logger ?? pino({ level: config.logLevel });

  const app = express();
  app.disable('x-powered-by');

  app.use(helmet());
  app.use(cors({ origin: config.clientOrigin, credentials: true }));
  app.use(createRequestLogger(logger));
  app.use(express.json({ limit: JSON_BODY_LIMIT }));
  app.use(cookieParser());

  app.use(`${API_PREFIX}/health`, createHealthRouter());

  app.use(notFoundHandler);
  app.use(createErrorHandler(logger));

  return app;
}
