import { z } from 'zod';
import { AppError } from '../../errors/AppError.js';
import {
  isAbortError,
  runProcess,
  type RunProcessResult,
} from './process.js';

export const MAX_SEARCH_RESULTS = 20;

export interface SearchConfig {
  ytDlpBin: string;
  timeoutMs: number;
}

export interface SearchResultEntry {
  id: string;
  title: string;
  channel: string;
  channelId: string;
  duration: number;
  thumbnail: string;
  url: string;
}

export interface SearchResult {
  entries: SearchResultEntry[];
}

const rawSearchEntrySchema = z
  .object({
    id: z.string(),
    title: z.string(),
    channel: z.string().nullish(),
    channel_id: z.string().nullish(),
    uploader: z.string().nullish(),
    uploader_id: z.string().nullish(),
    duration: z.number().nullish(),
    thumbnails: z.array(z.object({
      url: z.string(),
      width: z.number().optional(),
      height: z.number().optional(),
    })).nullish(),
    webpage_url: z.string().nullish(),
    url: z.string().nullish(),
  })
  .passthrough();

const rawSearchResultSchema = z
  .object({
    entries: z.array(rawSearchEntrySchema).nullish(),
  })
  .passthrough();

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
  config: SearchConfig,
  args: string[],
  signal: AbortSignal,
): Promise<RunProcessResult> {
  try {
    return await runProcess(config.ytDlpBin, args, { signal });
  } catch (error) {
    if (signal.aborted || isAbortError(error)) throw error;
    const message = error instanceof Error ? error.message : 'unknown error';
    throw new AppError(502, 'YT_DLP_FAILED', `yt-dlp search failed to start: ${message}`);
  }
}

function pickBestThumbnail(thumbnails: Array<{ url: string; width?: number; height?: number }> | null | undefined): string {
  if (!thumbnails || thumbnails.length === 0) return '';
  // Prefer square-ish thumbnails around 320x320
  const sorted = [...thumbnails].sort((a, b) => {
    const aScore = a.width && a.height ? Math.abs(a.width - 320) + Math.abs(a.height - 320) : 9999;
    const bScore = b.width && b.height ? Math.abs(b.width - 320) + Math.abs(b.height - 320) : 9999;
    return aScore - bScore;
  });
  return sorted[0]?.url ?? thumbnails[0]?.url ?? '';
}

export async function searchYouTube(
  config: SearchConfig,
  query: string,
  signal: AbortSignal,
): Promise<SearchResult> {
  const sanitizedQuery = query.trim().slice(0, 200);
  if (!sanitizedQuery) {
    throw new AppError(400, 'EMPTY_QUERY', 'Search query cannot be empty');
  }

  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, config.timeoutMs);
  timer.unref?.();

  const onAbort = (): void => {
    controller.abort();
  };
  if (signal.aborted) controller.abort();
  else signal.addEventListener('abort', onAbort, { once: true });

  let result: RunProcessResult;
  try {
    result = await runYtDlp(
      config,
      [
        `ytsearch${MAX_SEARCH_RESULTS}:${sanitizedQuery}`,
        '--dump-single-json',
        '--skip-download',
        '--no-warnings',
        '--flat-playlist',
      ],
      controller.signal,
    );
  } catch (error) {
    if (timedOut) {
      throw new AppError(
        504,
        'YT_DLP_TIMEOUT',
        `YouTube search timed out after ${config.timeoutMs}ms`,
      );
    }
    throw error;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', onAbort);
  }

  if (result.code !== 0) {
    throw new AppError(
      502,
      'YT_DLP_FAILED',
      toolErrorSummary('yt-dlp search failed', result.stderr, result.stdout),
    );
  }

  let raw: unknown;
  try {
    raw = JSON.parse(result.stdout.trim());
  } catch {
    throw new AppError(502, 'YT_DLP_FAILED', 'yt-dlp returned invalid search JSON');
  }

  const parsed = rawSearchResultSchema.safeParse(raw);
  if (!parsed.success) {
    throw new AppError(502, 'YT_DLP_FAILED', 'yt-dlp returned unexpected search payload');
  }

  const entries = parsed.data.entries ?? [];

  return {
    entries: entries.map((entry) => ({
      id: entry.id,
      title: cleanText(entry.title) || 'Unknown title',
      channel: cleanText(entry.channel ?? entry.uploader) || 'Unknown channel',
      channelId: cleanText(entry.channel_id ?? entry.uploader_id) || '',
      duration: entry.duration ?? 0,
      thumbnail: pickBestThumbnail(entry.thumbnails),
      url: entry.webpage_url ?? entry.url ?? `https://www.youtube.com/watch?v=${entry.id}`,
    })),
  };
}