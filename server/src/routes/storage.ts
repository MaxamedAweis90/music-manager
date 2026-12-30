import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { validate } from '../middleware/validate.js';
import type { JobQueue } from '../services/jobs/jobQueue.js';
import { resolveBulkSyncSelection } from '../services/storage/bulkService.js';
import { STORAGE_ACTIONS } from '../services/storage/stateMachine.js';

const objectIdSchema = z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid id');

const bulkBodySchema = z.strictObject({
  action: z.enum(STORAGE_ACTIONS),
  trackIds: z
    .array(objectIdSchema)
    .min(1)
    .refine((ids) => new Set(ids.map((id) => id.toLowerCase())).size === ids.length, {
      message: 'Duplicate track ids',
    })
    .optional(),
});

const reconcileBodySchema = z
  .strictObject({
    apply: z.boolean().optional(),
  })
  .optional()
  .transform((value) => value ?? {});

type BulkBody = z.infer<typeof bulkBodySchema>;
type ReconcileBody = z.infer<typeof reconcileBodySchema>;

export interface StorageRouterDeps {
  jobQueue: JobQueue;
  bulkRateLimiter: RequestHandler;
}

export function createStorageRouter(deps: StorageRouterDeps): Router {
  const { jobQueue, bulkRateLimiter } = deps;
  const router = Router();

  router.post(
    '/bulk',
    bulkRateLimiter,
    validate({ body: bulkBodySchema }),
    async (req, res) => {
      const body = req.validated!.body as BulkBody;
      const selection = await resolveBulkSyncSelection(body.action, body.trackIds);
      const { jobId } = await jobQueue.enqueue('bulk_sync', {
        action: body.action,
        trackIds: selection.trackIds,
        skippedCount: selection.skipped,
      });
      res.status(202).json({ jobId });
    },
  );

  router.post(
    '/reconcile',
    bulkRateLimiter,
    validate({ body: reconcileBodySchema }),
    async (req, res) => {
      const body = req.validated!.body as ReconcileBody;
      const { jobId } = await jobQueue.enqueue('reconcile', {
        apply: body.apply === true,
      });
      res.status(202).json({ jobId });
    },
  );

  return router;
}
