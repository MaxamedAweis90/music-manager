import { Router } from 'express';
import type { AppConfig } from '../config/env.js';
import { getSettingsStatus, updateYtDlp } from '../services/settings/settingsService.js';

export interface SettingsRouterDeps {
  config: AppConfig;
}

export function createSettingsRouter(deps: SettingsRouterDeps): Router {
  const { config } = deps;
  const router = Router();

  router.get('/status', async (_req, res) => {
    const status = await getSettingsStatus(config);
    res.status(200).json(status);
  });

  router.post('/yt-dlp/update', async (_req, res) => {
    const result = await updateYtDlp(config);
    res.status(200).json(result);
  });

  return router;
}
