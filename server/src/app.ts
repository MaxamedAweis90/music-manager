import cookieParser from 'cookie-parser';
import cors from 'cors';
import express, { type Express } from 'express';
import helmet from 'helmet';
import pino, { type Logger } from 'pino';
import type { AppConfig } from './config/env.js';
import { createCsrfGuard } from './middleware/csrfGuard.js';
import { createErrorHandler, notFoundHandler } from './middleware/errorHandler.js';
import { createRequestLogger } from './middleware/requestLogger.js';
import { createRequireAuth } from './middleware/requireAuth.js';
import { createAuthProtectedRouter, createAuthPublicRouter } from './routes/auth.js';
import { createCategoriesRouter } from './routes/categories.js';
import { createHealthRouter } from './routes/health.js';
import { createJobsRouter } from './routes/jobs.js';
import { createPlayerRouter } from './routes/player.js';
import { createPlaylistsRouter } from './routes/playlists.js';
import { createSettingsRouter } from './routes/settings.js';
import { createStorageRouter } from './routes/storage.js';
import { createTracksRouter } from './routes/tracks.js';
import { createAuthService } from './services/auth/authService.js';
import { createDefaultMailer, type Mailer } from './services/auth/mailer.js';
import {
  createAuthRateLimiters,
  type AuthRateLimits,
} from './services/auth/rateLimit.js';
import {
  IMPORT_DOWNLOAD_CONCURRENCY,
  JobQueue,
} from './services/jobs/jobQueue.js';
import { createJobEventHub } from './services/jobs/sseHub.js';
import { createImportJobHandler } from './services/media/importService.js';
import { createPlaylistImportJobHandler } from './services/media/playlistImportService.js';
import {
  createImportRateLimiter,
  createSearchRateLimiter,
  createSettingsUpdateRateLimiter,
  createStorageActionRateLimiter,
  type ImportRateLimits,
} from './services/media/rateLimit.js';
import type { SearchConfig } from './services/media/search.js';
import { createReconcileJobHandler } from './services/storage/reconcileService.js';
import {
  createBulkSyncJobHandler,
  createStorageJobHandlers,
} from './services/storage/syncService.js';

export interface AppDependencies {
  logger?: Logger;
  mailer?: Mailer;
  authRateLimits?: Partial<AuthRateLimits>;
  importRateLimits?: Partial<ImportRateLimits>;
  searchRateLimits?: Partial<ImportRateLimits>;
  storageActionRateLimits?: Partial<ImportRateLimits>;
  settingsUpdateRateLimits?: Partial<ImportRateLimits>;
  sseHeartbeatMs?: number;
  sseSessionCheckMs?: number;
}

export const API_PREFIX = '/api/v1';
export const JSON_BODY_LIMIT = '100kb';

export function createApp(config: AppConfig, deps: AppDependencies = {}): Express {
  const logger = deps.logger ?? pino({ level: config.logLevel });
  const mailer = deps.mailer ?? createDefaultMailer(config, logger);
  const authService = createAuthService({ config, logger, mailer });
  const rateLimiters = createAuthRateLimiters(deps.authRateLimits);
  const requireAuth = createRequireAuth(authService, config.cookieSecure);

  const jobEventHub = createJobEventHub();
  const jobQueue = new JobQueue({
    concurrency: config.queueConcurrency,
    typeConcurrency: { import_url: IMPORT_DOWNLOAD_CONCURRENCY },
    timeoutMs: config.importTimeoutMs,
    storageDir: config.storageDir,
    logger,
    hub: jobEventHub,
    handlers: {
      import_url: createImportJobHandler({ config }),
      import_playlist: createPlaylistImportJobHandler({ config }),
      bulk_sync: createBulkSyncJobHandler({ storageDir: config.storageDir }),
      reconcile: createReconcileJobHandler({ storageDir: config.storageDir }),
      ...createStorageJobHandlers({ storageDir: config.storageDir }),
    },
  });
  const importRateLimiter = createImportRateLimiter(deps.importRateLimits);
  const storageRateLimiter = createImportRateLimiter(deps.importRateLimits);
  const searchRateLimiter = createSearchRateLimiter(deps.searchRateLimits);
  const storageActionRateLimiter = createStorageActionRateLimiter(
    deps.storageActionRateLimits,
  );
  const settingsUpdateRateLimiter = createSettingsUpdateRateLimiter(
    deps.settingsUpdateRateLimits,
  );

  const app = express();
  app.locals.jobQueue = jobQueue;
  app.locals.jobEventHub = jobEventHub;
  app.disable('x-powered-by');

  app.use(helmet());
  app.use(cors({ origin: config.clientOrigin, credentials: true }));
  app.use(createRequestLogger(logger));
  app.use(createCsrfGuard(config.clientOrigin));
  app.use(express.json({ limit: JSON_BODY_LIMIT }));
  app.use(cookieParser());

  // Public routes
  app.use(`${API_PREFIX}/health`, createHealthRouter());
  app.use(
    `${API_PREFIX}/auth`,
    createAuthPublicRouter({
      authService,
      rateLimiters,
      cookieSecure: config.cookieSecure,
    }),
  );

  // Everything else under /api/v1 requires a valid session cookie
  app.use(API_PREFIX, requireAuth);
  app.use(
    `${API_PREFIX}/auth`,
    createAuthProtectedRouter({ authService, cookieSecure: config.cookieSecure }),
  );
  app.use(
    `${API_PREFIX}/jobs`,
    createJobsRouter({
      hub: jobEventHub,
      heartbeatMs: deps.sseHeartbeatMs ?? 15_000,
      sessionCheckMs: deps.sseSessionCheckMs ?? 30_000,
      authService,
      logger,
    }),
  );
  const searchConfig: SearchConfig = {
    ytDlpBin: config.ytDlpBin,
    timeoutMs: config.ytDlpTimeoutMs,
  };
  app.use(
    `${API_PREFIX}/tracks`,
    createTracksRouter({
      jobQueue,
      importRateLimiter,
      searchRateLimiter,
      storageActionRateLimiter,
      storageDir: config.storageDir,
      searchConfig,
    }),
  );
  app.use(`${API_PREFIX}/categories`, createCategoriesRouter());
  app.use(
    `${API_PREFIX}/playlists`,
    createPlaylistsRouter({
      jobQueue,
      importRateLimiter,
      config: { ytDlpBin: config.ytDlpBin, timeoutMs: config.ytDlpTimeoutMs },
    }),
  );
  app.use(
    `${API_PREFIX}/storage`,
    createStorageRouter({ jobQueue, bulkRateLimiter: storageRateLimiter }),
  );
  app.use(`${API_PREFIX}/player`, createPlayerRouter());
  app.use(
    `${API_PREFIX}/settings`,
    createSettingsRouter({ config, updateRateLimiter: settingsUpdateRateLimiter }),
  );

  app.use(notFoundHandler);
  app.use(createErrorHandler(logger));

  return app;
}
