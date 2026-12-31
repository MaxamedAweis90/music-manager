import { Router, type RequestHandler } from 'express';
import { z } from 'zod';
import { AppError } from '../errors/AppError.js';
import { validate } from '../middleware/validate.js';
import { JobModel } from '../models/Job.js';
import { TRACK_STORAGE_STATES, TrackModel } from '../models/Track.js';
import type { JobQueue } from '../services/jobs/jobQueue.js';
import {
  cursorMatchesSort,
  decodeTrackCursor,
  isValidTrackCursor,
  TRACK_SORTS,
  type TrackSort,
} from '../services/library/cursor.js';
import {
  getTrack,
  listTracks,
  updateTrack,
} from '../services/library/trackService.js';
import { resolveDownloadStates } from '../services/media/downloadHistory.js';
import { MEDIA_PRESETS } from '../services/media/presets.js';
import { searchYouTube, type SearchConfig } from '../services/media/search.js';
import { youtubeSourceIdFromUrl, youtubeUrlSchema } from '../services/media/url.js';
import { sendFileResponse, sendGridFSResponse } from '../services/streaming/fileResponse.js';
import { parseRangeHeader } from '../services/streaming/range.js';
import {
  getTrackAudioResource,
  getTrackCoverResource,
  ifNoneMatchSatisfied,
  resourceEtag,
  resourceLastModified,
  type TrackFileResource,
} from '../services/streaming/streamService.js';
import {
  assertTrackStorageAction,
  deleteTrackWithFiles,
  STORAGE_JOB_TYPES,
} from '../services/storage/syncService.js';
import { STORAGE_ACTIONS } from '../services/storage/stateMachine.js';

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
  sort: z.enum(TRACK_SORTS).default('createdAt:desc'),
}).superRefine((value, ctx) => {
  if (!value.cursor) return;
  const decoded = decodeTrackCursor(value.cursor);
  if (!decoded) return;
  if (!cursorMatchesSort(decoded, value.sort)) {
    ctx.addIssue({
      code: 'custom',
      path: ['cursor'],
      message: 'Cursor does not match sort order',
    });
  }
});

const trackIdParamsSchema = z.object({ id: objectIdSchema });
const storageActionParamsSchema = z.object({
  id: objectIdSchema,
  action: z.enum(STORAGE_ACTIONS),
});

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
type StorageActionParams = z.infer<typeof storageActionParamsSchema>;
type ImportBody = z.infer<typeof importBodySchema>;
type PatchBody = z.infer<typeof patchBodySchema>;

export interface TracksRouterDeps {
  jobQueue: JobQueue;
  importRateLimiter: RequestHandler;
  searchRateLimiter: RequestHandler;
  storageActionRateLimiter: RequestHandler;
  storageDir: string;
  searchConfig: SearchConfig;
}

export function createTracksRouter(deps: TracksRouterDeps): Router {
  const {
    jobQueue,
    importRateLimiter,
    searchRateLimiter,
    storageActionRateLimiter,
    storageDir,
    searchConfig,
  } = deps;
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
      sendTrackResource(req, res, next, 'audio', resource, {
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

    sendTrackResource(req, res, next, 'audio', resource, {
      status: 200,
      acceptRanges: true,
    });
  };

  const serveCover: RequestHandler = async (req, res, next) => {
    const { id } = req.validated!.params as TrackIdParams;
    const resource = await getTrackCoverResource(storageDir, id);
    const etag = resourceEtag(resource);
    const cacheHeaders = {
      'Cache-Control': 'private, max-age=86400',
      ETag: etag,
      'Last-Modified': resourceLastModified(resource).toUTCString(),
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

    sendTrackResource(req, res, next, 'cover', resource, {
      status: 200,
      headers: cacheHeaders,
    });
  };

  const sendTrackResource = (
    req: Parameters<RequestHandler>[0],
    res: Parameters<RequestHandler>[1],
    next: Parameters<RequestHandler>[2],
    kind: 'audio' | 'cover',
    resource: TrackFileResource,
    options: {
      status: number;
      start?: number;
      end?: number;
      acceptRanges?: boolean;
      headers?: Record<string, string>;
    },
  ): void => {
    if (resource.source === 'local') {
      sendFileResponse(req, res, next, {
        filePath: resource.filePath,
        size: resource.size,
        contentType: resource.contentType,
        ...options,
      });
    } else {
      sendGridFSResponse(req, res, next, {
        kind,
        fileId: resource.fileId,
        size: resource.size,
        contentType: resource.contentType,
        ...options,
      });
    }
  };

  router.post(
    '/import',
    importRateLimiter,
    validate({ body: importBodySchema }),
    async (req, res) => {
      const body = req.validated!.body as ImportBody;
      const sourceId = youtubeSourceIdFromUrl(body.url);
      if (sourceId) {
        const [existingTrack, activeJob] = await Promise.all([
          TrackModel.findOne({ sourceId }).select({ _id: 1 }).lean().exec(),
          JobModel.findOne({
            type: 'import_url',
            status: { $in: ['queued', 'running'] },
            'payload.sourceId': sourceId,
          })
            .select({ _id: 1 })
            .lean()
            .exec(),
        ]);
        if (existingTrack) {
          throw new AppError(
            409,
            'TRACK_ALREADY_EXISTS',
            'This track is already in your library',
            { trackId: existingTrack._id.toString() },
          );
        }
        if (activeJob) {
          throw new AppError(
            409,
            'IMPORT_IN_PROGRESS',
            'This track is already being downloaded',
            { jobId: activeJob._id.toString() },
          );
        }
      }
      const { jobId } = await jobQueue.enqueue('import_url', {
        url: body.url,
        preset: body.preset,
        ...(sourceId ? { sourceId } : {}),
      });
      res.status(202).json({ jobId });
    },
  );

  const searchQuerySchema = z.strictObject({
    q: z.string().trim().min(1).max(200),
  });

  type SearchQuery = z.infer<typeof searchQuerySchema>;

  router.get(
    '/search',
    searchRateLimiter,
    validate({ query: searchQuerySchema }),
    async (req, res) => {
      const query = req.validated!.query as SearchQuery;
      const controller = new AbortController();
      const onClose = (): void => {
        if (!res.writableEnded) controller.abort();
      };
      res.once('close', onClose);
      try {
        const result = await searchYouTube(searchConfig, query.q, controller.signal);
        const states = await resolveDownloadStates(result.entries.map((entry) => entry.id));
        const entries = result.entries.map((entry) => {
          const state = states.get(entry.id) ?? {
            downloadState: 'not_downloaded' as const,
            trackId: null,
          };
          return { ...entry, ...state };
        });
        res.status(200).json({ entries });
      } catch (error) {
        if (controller.signal.aborted && !res.headersSent) {
          return;
        }
        throw error;
      } finally {
        res.off('close', onClose);
      }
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

  router.post(
    '/:id/storage/:action',
    storageActionRateLimiter,
    validate({ params: storageActionParamsSchema }),
    async (req, res) => {
      const { id, action } = req.validated!.params as StorageActionParams;
      await assertTrackStorageAction(id, action);
      const { jobId } = await jobQueue.enqueue(STORAGE_JOB_TYPES[action], {
        trackId: id,
      });
      res.status(202).json({ jobId });
    },
  );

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
    await deleteTrackWithFiles(storageDir, id);
    res.status(200).json({ success: true });
  });

  return router;
}
