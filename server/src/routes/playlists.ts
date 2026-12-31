import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { AppError } from '../errors/AppError.js';
import { validate } from '../middleware/validate.js';
import type { JobQueue } from '../services/jobs/jobQueue.js';
import { MEDIA_PRESETS } from '../services/media/presets.js';
import { youtubeUrlSchema } from '../services/media/url.js';
import {
  addTrackToPlaylist,
  createPlaylist,
  deletePlaylist,
  getPlaylist,
  listPlaylists,
  removeTrackFromPlaylist,
  setPlaylistTracks,
  updatePlaylist,
} from '../services/library/playlistService.js';
import {
  previewPlaylistEntries,
} from '../services/media/playlistImportService.js';

const objectIdSchema = z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid id');

const playlistIdParamsSchema = z.object({ id: objectIdSchema });
const playlistTrackParamsSchema = z.object({
  id: objectIdSchema,
  trackId: objectIdSchema,
});

const createBodySchema = z.strictObject({
  name: z.string().trim().min(1).max(160),
  description: z.string().trim().max(1000).optional(),
});

const updateBodySchema = z
  .strictObject({
    name: z.string().trim().min(1).max(160).optional(),
    description: z.string().trim().max(1000).optional(),
  })
  .refine((value) => value.name !== undefined || value.description !== undefined, {
    message: 'Provide at least one field to update',
  });

const importPreviewBodySchema = z.strictObject({
  url: youtubeUrlSchema,
});

const importBodySchema = z.strictObject({
  url: youtubeUrlSchema,
  preset: z.enum(MEDIA_PRESETS),
  name: z.string().trim().min(1).max(160).optional(),
  entryIndices: z
    .array(z.number().int().min(0))
    .optional()
    .refine(
      (ids) => !ids || new Set(ids).size === ids.length,
      { message: 'Duplicate entry indices' },
    ),
});

const setTracksBodySchema = z.strictObject({
  trackIds: z
    .array(objectIdSchema)
    .max(5000)
    .refine((ids) => new Set(ids.map((id) => id.toLowerCase())).size === ids.length, {
      message: 'Duplicate track ids',
    }),
});

type PlaylistIdParams = z.infer<typeof playlistIdParamsSchema>;
type PlaylistTrackParams = z.infer<typeof playlistTrackParamsSchema>;
type CreateBody = z.infer<typeof createBodySchema>;
type UpdateBody = z.infer<typeof updateBodySchema>;
type SetTracksBody = z.infer<typeof setTracksBodySchema>;
type ImportBody = z.infer<typeof importBodySchema>;

export interface PlaylistsRouterDeps {
  jobQueue: JobQueue;
  importRateLimiter: RequestHandler;
  config: { ytDlpBin: string; timeoutMs: number };
}

export function createPlaylistsRouter(deps: PlaylistsRouterDeps): Router {
  const { jobQueue, importRateLimiter, config } = deps;
  const router = Router();

  router.post(
    '/import/preview',
    importRateLimiter,
    validate({ body: importPreviewBodySchema }),
    async (req, res) => {
      const body = req.validated!.body as { url: string };
      const controller = new AbortController();
      let timedOut = false;
      const timer = setTimeout(() => {
        timedOut = true;
        controller.abort();
      }, config.timeoutMs);
      timer.unref?.();
      const onClose = (): void => {
        if (!res.writableEnded) controller.abort();
      };
      res.once('close', onClose);
      try {
        const preview = await previewPlaylistEntries(
          { ytDlpBin: config.ytDlpBin },
          body.url,
          controller.signal,
        );
        res.status(200).json(preview);
      } catch (error) {
        if (timedOut) {
          throw new AppError(
            504,
            'YT_DLP_TIMEOUT',
            `yt-dlp playlist preview timed out after ${config.timeoutMs}ms`,
          );
        }
        if (controller.signal.aborted && !res.headersSent) return;
        throw error;
      } finally {
        clearTimeout(timer);
        res.off('close', onClose);
      }
    },
  );

  router.post(
    '/import',
    importRateLimiter,
    validate({ body: importBodySchema }),
    async (req, res) => {
      const body = req.validated!.body as ImportBody;
      const { jobId } = await jobQueue.enqueue('import_playlist', {
        url: body.url,
        preset: body.preset,
        ...(body.name !== undefined ? { name: body.name } : {}),
        ...(body.entryIndices !== undefined ? { entryIndices: body.entryIndices } : {}),
      });
      res.status(202).json({ jobId });
    },
  );

  router.get('/', async (_req, res) => {
    const items = await listPlaylists();
    res.status(200).json({ items });
  });

  router.post('/', validate({ body: createBodySchema }), async (req, res) => {
    const body = req.validated!.body as CreateBody;
    const playlist = await createPlaylist({
      name: body.name,
      ...(body.description !== undefined ? { description: body.description } : {}),
    });
    res.status(201).json({ playlist });
  });

  router.get(
    '/:id',
    validate({ params: playlistIdParamsSchema }),
    async (req, res) => {
      const { id } = req.validated!.params as PlaylistIdParams;
      const detail = await getPlaylist(id);
      res.status(200).json(detail);
    },
  );

  router.patch(
    '/:id',
    validate({ params: playlistIdParamsSchema, body: updateBodySchema }),
    async (req, res) => {
      const { id } = req.validated!.params as PlaylistIdParams;
      const body = req.validated!.body as UpdateBody;
      const playlist = await updatePlaylist(id, {
        ...(body.name !== undefined ? { name: body.name } : {}),
        ...(body.description !== undefined ? { description: body.description } : {}),
      });
      res.status(200).json({ playlist });
    },
  );

  router.delete(
    '/:id',
    validate({ params: playlistIdParamsSchema }),
    async (req, res) => {
      const { id } = req.validated!.params as PlaylistIdParams;
      await deletePlaylist(id);
      res.status(200).json({ success: true });
    },
  );

  router.put(
    '/:id/tracks',
    validate({ params: playlistIdParamsSchema, body: setTracksBodySchema }),
    async (req, res) => {
      const { id } = req.validated!.params as PlaylistIdParams;
      const body = req.validated!.body as SetTracksBody;
      const playlist = await setPlaylistTracks(id, body.trackIds);
      res.status(200).json({ playlist });
    },
  );

  router.post(
    '/:id/tracks/:trackId',
    validate({ params: playlistTrackParamsSchema }),
    async (req, res) => {
      const { id, trackId } = req.validated!.params as PlaylistTrackParams;
      const playlist = await addTrackToPlaylist(id, trackId);
      res.status(200).json({ playlist });
    },
  );

  router.delete(
    '/:id/tracks/:trackId',
    validate({ params: playlistTrackParamsSchema }),
    async (req, res) => {
      const { id, trackId } = req.validated!.params as PlaylistTrackParams;
      const playlist = await removeTrackFromPlaylist(id, trackId);
      res.status(200).json({ playlist });
    },
  );

  return router;
}
