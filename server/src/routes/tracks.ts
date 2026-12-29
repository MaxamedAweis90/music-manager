import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { AppError } from '../errors/AppError.js';
import { validate } from '../middleware/validate.js';
import { TRACK_STORAGE_STATES } from '../models/Track.js';
import type { JobQueue } from '../services/jobs/jobQueue.js';
import {
  decodeTrackCursor,
  isValidTrackCursor,
  type TrackSort,
} from '../services/library/cursor.js';
import {
  deleteTrackMetadata,
  getTrack,
  listTracks,
  updateTrack,
} from '../services/library/trackService.js';
import { MEDIA_PRESETS } from '../services/media/presets.js';
import { youtubeUrlSchema } from '../services/media/url.js';
import { sendFileResponse } from '../services/streaming/fileResponse.js';
import { parseRangeHeader } from '../services/streaming/range.js';
import {
  fileEtag,
  getTrackAudioResource,
  getTrackCoverResource,
  ifNoneMatchSatisfied,
} from '../services/streaming/streamService.js';

const objectIdSchema = z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid id');

const listQuerySchema = z.strictObject({
  cursor: z
    .string()
    .min(1)
    .max(512)
    .refine(isValidTrackCursor, { message: 'Invalid cursor', path: ['cursor'] })
    .optional(),
  limit: z.coerce.number().int().min(1).max(100).default(24),
  q: z.string().trim().min(1).max(200).optional(),
  storageState: z.enum(TRACK_STORAGE_STATES).optional(),
  categoryId: objectIdSchema.optional(),
  sort: z.enum(['createdAt:desc', 'createdAt:asc']).default('createdAt:desc'),
});

const trackIdParamsSchema = z.object({ id: objectIdSchema });

const importBodySchema = z.strictObject({
  url: youtubeUrlSchema,
  preset: z.enum(MEDIA_PRESETS),
});

const patchBodySchema = z
  .strictObject({
    title: z.string().trim().min(1).max(300).optional(),
    artist: z.string().trim().max(300).optional(),
    album: z.string().trim().max(300).optional(),
    categoryIds: z
      .array(objectIdSchema)
      .max(100)
      .refine((ids) => new Set(ids.map((id) => id.toLowerCase())).size === ids.length, {
        message: 'Duplicate category ids',
      })
      .optional(),
  })
  .refine(
    (value) =>
      value.title !== undefined ||
      value.artist !== undefined ||
      value.album !== undefined ||
      value.categoryIds !== undefined,
    { message: 'Provide at least one field to update' },
  );

type ListQuery = z.infer<typeof listQuerySchema>;
type TrackIdParams = z.infer<typeof trackIdParamsSchema>;
type ImportBody = z.infer<typeof importBodySchema>;
type PatchBody = z.infer<typeof patchBodySchema>;

export interface TracksRouterDeps {
  jobQueue: JobQueue;
  importRateLimiter: RequestHandler;
  storageDir: string;
}

export function createTracksRouter(deps: TracksRouterDeps): Router {
  const { jobQueue, importRateLimiter, storageDir } = deps;
  const router = Router();

  const streamTrack: RequestHandler = async (req, res, next) => {
    const { id } = req.validated!.params as TrackIdParams;
    const resource = await getTrackAudioResource(storageDir, id);
    const parsed = parseRangeHeader(req.headers.range, resource.size);

    if (parsed.kind === 'unsatisfiable') {
      res.setHeader('Accept-Ranges', 'bytes');
      res.setHeader('Content-Range', `bytes */${resource.size}`);
      const message =
        parsed.reason === 'multi'
          ? 'Multiple byte ranges are not supported'
          : parsed.reason === 'malformed'
            ? 'Invalid Range header'
            : 'Requested range is not satisfiable';
      throw new AppError(416, 'RANGE_NOT_SATISFIABLE', message);
    }

    if (parsed.kind === 'range') {
      sendFileResponse(req, res, next, {
        filePath: resource.filePath,
        size: resource.size,
        contentType: resource.contentType,
        status: 206,
        start: parsed.start,
        end: parsed.end,
        acceptRanges: true,
        headers: {
          'Content-Range': `bytes ${parsed.start}-${parsed.end}/${resource.size}`,
        },
      });
      return;
    }

    sendFileResponse(req, res, next, {
      filePath: resource.filePath,
      size: resource.size,
      contentType: resource.contentType,
      status: 200,
      acceptRanges: true,
    });
  };

  const serveCover: RequestHandler = async (req, res, next) => {
    const { id } = req.validated!.params as TrackIdParams;
    const resource = await getTrackCoverResource(storageDir, id);
    const etag = fileEtag(resource.stat);
    const cacheHeaders = {
      'Cache-Control': 'private, max-age=86400',
      ETag: etag,
      'Last-Modified': resource.stat.mtime.toUTCString(),
    };

    const rawIfNoneMatch = req.headers['if-none-match'];
    const ifNoneMatch = Array.isArray(rawIfNoneMatch)
      ? rawIfNoneMatch.join(',')
      : rawIfNoneMatch;
    if (ifNoneMatchSatisfied(ifNoneMatch, etag)) {
      res.status(304);
      for (const [name, value] of Object.entries(cacheHeaders)) {
        res.setHeader(name, value);
      }
      res.end();
      return;
    }

    sendFileResponse(req, res, next, {
      filePath: resource.filePath,
      size: resource.size,
      contentType: resource.contentType,
      status: 200,
      headers: cacheHeaders,
    });
  };

  router.post(
    '/import',
    importRateLimiter,
    validate({ body: importBodySchema }),
    async (req, res) => {
      const body = req.validated!.body as ImportBody;
      const { jobId } = await jobQueue.enqueue('import_url', {
        url: body.url,
        preset: body.preset,
      });
      res.status(202).json({ jobId });
    },
  );

  router.get('/', validate({ query: listQuerySchema }), async (req, res) => {
    const query = req.validated!.query as ListQuery;
    const cursor = query.cursor ? decodeTrackCursor(query.cursor) : null;
    const result = await listTracks({
      limit: query.limit,
      sort: query.sort as TrackSort,
      ...(cursor ? { cursor } : {}),
      ...(query.q !== undefined ? { q: query.q } : {}),
      ...(query.storageState !== undefined ? { storageState: query.storageState } : {}),
      ...(query.categoryId !== undefined ? { categoryId: query.categoryId } : {}),
    });
    res.status(200).json(result);
  });

  router.get(
    '/:id/stream',
    validate({ params: trackIdParamsSchema }),
    streamTrack,
  );
  router.head(
    '/:id/stream',
    validate({ params: trackIdParamsSchema }),
    streamTrack,
  );

  router.get(
    '/:id/cover',
    validate({ params: trackIdParamsSchema }),
    serveCover,
  );
  router.head(
    '/:id/cover',
    validate({ params: trackIdParamsSchema }),
    serveCover,
  );

  router.get('/:id', validate({ params: trackIdParamsSchema }), async (req, res) => {
    const { id } = req.validated!.params as TrackIdParams;
    const track = await getTrack(id);
    res.status(200).json({ track });
  });

  router.patch(
    '/:id',
    validate({ params: trackIdParamsSchema, body: patchBodySchema }),
    async (req, res) => {
      const { id } = req.validated!.params as TrackIdParams;
      const body = req.validated!.body as PatchBody;
      const track = await updateTrack(id, {
        ...(body.title !== undefined ? { title: body.title } : {}),
        ...(body.artist !== undefined ? { artist: body.artist } : {}),
        ...(body.album !== undefined ? { album: body.album } : {}),
        ...(body.categoryIds !== undefined ? { categoryIds: body.categoryIds } : {}),
      });
      res.status(200).json({ track });
    },
  );

  router.delete('/:id', validate({ params: trackIdParamsSchema }), async (req, res) => {
    const { id } = req.validated!.params as TrackIdParams;
    await deleteTrackMetadata(id);
    res.status(200).json({ success: true });
  });

  return router;
}
