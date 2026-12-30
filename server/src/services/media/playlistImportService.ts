import { z } from 'zod';
import type { AppConfig } from '../../config/env.js';
import { AppError } from '../../errors/AppError.js';
import type { JobHandler, JobHandlerResult } from '../jobs/jobQueue.js';
import { createPlaylist, setPlaylistTracks } from '../library/playlistService.js';
import { MEDIA_PRESETS } from './presets.js';
import {
  isAbortError,
  runProcess,
  throwIfAborted,
  type RunProcessResult,
} from './process.js';
import { normalizeYouTubeUrl, youtubeUrlSchema } from './url.js';

export const MAX_PLAYLIST_ENTRIES = 200;

export const playlistImportPayloadSchema = z
  .object({
    url: youtubeUrlSchema,
    preset: z.enum(MEDIA_PRESETS),
    name: z.string().trim().min(1).max(160).optional(),
  })
  .strict();

export type PlaylistImportPayload = z.infer<typeof playlistImportPayloadSchema>;

const rawPlaylistEntrySchema = z
  .object({
    id: z.union([z.string(), z.number()]).nullish(),
    url: z.string().nullish(),
    webpage_url: z.string().nullish(),
    title: z.string().nullish(),
  })
  .passthrough();

const rawPlaylistSchema = z
  .object({
    id: z.union([z.string(), z.number()]).optional(),
    title: z.string().nullish(),
    entries: z.array(rawPlaylistEntrySchema).nullish(),
  })
  .passthrough();

type RawPlaylistEntry = z.infer<typeof rawPlaylistEntrySchema>;

interface PlaylistDiscovery {
  title: string;
  entries: RawPlaylistEntry[];
}

interface ResolvedEntry {
  url: string | null;
  sourceId: string | null;
  title: string;
}

export interface PlaylistImportEntryResult {
  index: number;
  url: string | null;
  sourceId: string | null;
  title: string;
  status: 'imported' | 'failed' | 'skipped';
  trackId?: string;
  jobId?: string;
  error?: string;
}

export interface PlaylistImportResult {
  playlistId: string | null;
  playlistTitle: string;
  sourceUrl: string;
  total: number;
  imported: number;
  failed: number;
  skipped: number;
  entries: PlaylistImportEntryResult[];
}

function cleanText(value: string | null | undefined, maxLength = 300): string {
  if (typeof value !== 'string') return '';
  return value.trim().slice(0, maxLength);
}

function toolErrorSummary(label: string, stderr: string, stdout: string): string {
  const lines = `${stderr}\n${stdout}`
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const tail = lines.slice(-3).join(' | ');
  return tail ? `${label}: ${tail.slice(0, 500)}` : label;
}

async function runYtDlp(
  config: AppConfig,
  args: string[],
  signal: AbortSignal,
): Promise<RunProcessResult> {
  try {
    return await runProcess(config.ytDlpBin, args, { signal });
  } catch (error) {
    if (signal.aborted || isAbortError(error)) throw error;
    const message = error instanceof Error ? error.message : 'unknown error';
    throw new AppError(502, 'YT_DLP_FAILED', `yt-dlp playlist listing failed to start: ${message}`);
  }
}

async function discoverPlaylist(
  config: AppConfig,
  url: string,
  signal: AbortSignal,
): Promise<PlaylistDiscovery> {
  const result = await runYtDlp(
    config,
    ['--flat-playlist', '--dump-single-json', '--skip-download', '--no-warnings', url],
    signal,
  );
  if (result.code !== 0) {
    throw new AppError(
      502,
      'YT_DLP_FAILED',
      toolErrorSummary('yt-dlp playlist listing failed', result.stderr, result.stdout),
    );
  }

  let raw: unknown;
  try {
    raw = JSON.parse(result.stdout.trim());
  } catch {
    throw new AppError(502, 'YT_DLP_FAILED', 'yt-dlp returned invalid playlist JSON');
  }
  const parsed = rawPlaylistSchema.safeParse(raw);
  if (!parsed.success) {
    throw new AppError(502, 'YT_DLP_FAILED', 'yt-dlp returned an unexpected playlist payload');
  }
  const entries = parsed.data.entries ?? [];
  if (entries.length === 0) {
    throw new AppError(422, 'PLAYLIST_EMPTY', 'Playlist has no entries');
  }
  return {
    title: cleanText(parsed.data.title, 160) || 'Imported playlist',
    entries,
  };
}

function resolveEntry(
  entry: RawPlaylistEntry,
  index: number,
): ResolvedEntry {
  let url: string | null = null;
  for (const candidate of [entry.webpage_url, entry.url]) {
    if (typeof candidate !== 'string' || !candidate.trim()) continue;
    try {
      url = normalizeYouTubeUrl(candidate);
      break;
    } catch {
      // Try the next candidate or fall back to the entry id.
    }
  }
  const id =
    entry.id !== undefined && entry.id !== null ? String(entry.id).trim() : '';
  if (!url && id && /^[A-Za-z0-9_-]{6,}$/.test(id)) {
    url = `https://www.youtube.com/watch?v=${id}`;
  }
  let sourceId = id || null;
  if (!sourceId && url) {
    try {
      const parsed = new URL(url);
      sourceId =
        parsed.searchParams.get('v') ||
        parsed.pathname.replace(/^\/+/, '') ||
        null;
    } catch {
      sourceId = null;
    }
  }
  const title = cleanText(entry.title) || `Entry ${index + 1}`;
  return { url, sourceId, title };
}

export function createPlaylistImportJobHandler(deps: { config: AppConfig }): JobHandler {
  const { config } = deps;

  return async ({
    payload,
    signal,
    report,
    runChild,
  }): Promise<JobHandlerResult> => {
    const parsedPayload = playlistImportPayloadSchema.safeParse(payload);
    if (!parsedPayload.success) {
      throw new AppError(400, 'INVALID_JOB_PAYLOAD', 'Invalid playlist import job payload');
    }
    const { url, preset, name } = parsedPayload.data;

    await report('listing', 0, 'Listing playlist entries');
    const playlist = await discoverPlaylist(config, url, signal);
    await report(
      'listing',
      100,
      `Found ${playlist.entries.length} playlist entr${playlist.entries.length === 1 ? 'y' : 'ies'}`,
    );
    throwIfAborted(signal);

    const total = playlist.entries.length;
    const entries: PlaylistImportEntryResult[] = [];
    const importedTrackIds: string[] = [];
    let imported = 0;
    let failed = 0;
    let skipped = 0;

    for (let index = 0; index < total; index += 1) {
      throwIfAborted(signal);
      const resolved = resolveEntry(playlist.entries[index]!, index);

      if (index >= MAX_PLAYLIST_ENTRIES) {
        skipped += 1;
        entries.push({
          index,
          url: resolved.url,
          sourceId: resolved.sourceId,
          title: resolved.title,
          status: 'skipped',
          error: `Playlist entry limit of ${MAX_PLAYLIST_ENTRIES} exceeded`,
        });
        continue;
      }

      if (!resolved.url) {
        skipped += 1;
        entries.push({
          index,
          url: null,
          sourceId: resolved.sourceId,
          title: resolved.title,
          status: 'skipped',
          error: 'Unsupported or missing entry URL',
        });
        await report(
          'importing',
          Math.round(((index + 1) / total) * 100),
          `Skipped ${resolved.title}`,
        );
        continue;
      }

      await report(
        'importing',
        Math.round((index / total) * 100),
        `Importing ${index + 1} of ${total}: ${resolved.title}`,
      );
      const child = await runChild('import_url', { url: resolved.url, preset });
      if (child.status === 'completed' && child.trackId) {
        imported += 1;
        importedTrackIds.push(child.trackId);
        entries.push({
          index,
          url: resolved.url,
          sourceId: resolved.sourceId,
          title: resolved.title,
          status: 'imported',
          trackId: child.trackId,
          jobId: child.jobId,
        });
      } else {
        failed += 1;
        entries.push({
          index,
          url: resolved.url,
          sourceId: resolved.sourceId,
          title: resolved.title,
          status: 'failed',
          jobId: child.jobId,
          error: child.error?.message ?? 'Import failed',
        });
      }
      await report(
        'importing',
        Math.round(((index + 1) / total) * 100),
        `Imported ${imported} of ${total} (${failed} failed, ${skipped} skipped)`,
      );
    }

    throwIfAborted(signal);

    const playlistTitle = cleanText(name, 160) || playlist.title;
    let playlistId: string | null = null;
    if (importedTrackIds.length > 0) {
      const created = await createPlaylist({
        name: playlistTitle,
        description: `Imported from ${url}`.slice(0, 1000),
      });
      await setPlaylistTracks(created.id, importedTrackIds);
      playlistId = created.id;
    }

    await report(
      'importing',
      100,
      `Finished: ${imported} imported, ${failed} failed, ${skipped} skipped`,
    );

    const result: PlaylistImportResult = {
      playlistId,
      playlistTitle,
      sourceUrl: url,
      total,
      imported,
      failed,
      skipped,
      entries,
    };
    return { result: { ...result } };
  };
}
