import { Router, type RequestHandler } from 'express';
import type { AppConfig } from '../config/env.js';
import {
  getSettingsStatus,
  updateYtDlp,
  type YtDlpUpdateResult,
} from '../services/settings/settingsService.js';

export interface SettingsRouterDeps {
  config: AppConfig;
  updateRateLimiter: RequestHandler;
}

export function createSettingsRouter(deps: SettingsRouterDeps): Router {
  const { config, updateRateLimiter } = deps;
  const router = Router();
  let pendingUpdate: Promise<YtDlpUpdateResult> | null = null;

  router.get('/status', async (_req, res) => {
    const status = await getSettingsStatus(config);
    res.status(200).json(status);
  });

  router.post('/yt-dlp/update', updateRateLimiter, async (_req, res) => {
    if (!pendingUpdate) {
      const promise = updateYtDlp(config);
      pendingUpdate = promise;
      const clear = (): void => {
        if (pendingUpdate === promise) pendingUpdate = null;
      };
      promise.then(clear, clear);
    }
    const result = await pendingUpdate;
    res.status(200).json(result);
  });

  return router;
}
