import { Router } from 'express';
import { getDbStatus, type DbStatus } from '../db/mongo.js';
import { AppError } from '../errors/AppError.js';

export function createHealthRouter(statusFn: () => DbStatus = getDbStatus): Router {
  const router = Router();

  router.get('/', (_req, res, next) => {
    if (statusFn() !== 'connected') {
      next(new AppError(503, 'SERVICE_UNAVAILABLE', 'Database is not connected'));
      return;
    }
    res.status(200).json({ status: 'ok', db: 'connected' });
  });

  return router;
}
