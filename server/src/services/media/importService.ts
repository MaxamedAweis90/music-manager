import crypto from 'node:crypto';
import { createReadStream } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { Types } from 'mongoose';
import { z } from 'zod';
import type { AppConfig } from '../../config/env.js';
import { AppError } from '../../errors/AppError.js';
import { TrackModel } from '../../models/Track.js';
import type { JobHandler, ReportableJobStage } from '../jobs/jobQueue.js';
import { recordDownload } from './downloadHistory.js';
import {
  isCopyCompatible,
  MEDIA_PRESETS,
  MEDIA_PRESET_SPECS,
} from './presets.js';
import {
  createAbortError,
  isAbortError,
  runProcess,
  throwIfAborted,
  type RunProcessOptions,
  type RunProcessResult,
} from './process.js';
import { youtubeUrlSchema } from './url.js';
import { ensureStorageDirs } from '../../utils/filesystem.js';

const MAX_COVER_BYTES = 10 * 1024 * 1024;
const COVER_DOWNLOAD_TIMEOUT_MS = 15_000;
const COVER_SCALE_FILTER =
  "scale='min(640,iw)':'min(640,ih)':force_original_aspect_ratio=decrease";

const importPayloadSchema = z.object({
  url: youtubeUrlSchema,
  preset: z.enum(MEDIA_PRESETS),
  sourceId: z.string().trim().min(1).max(64).optional(),
});

const rawMetadataSchema = z
  .object({
    id: z.union([z.string(), z.number()]).transform((value) => String(value)),
    title: z.string().nullish(),
    track: z.string().nullish(),
    artist: z.string().nullish(),
    creator: z.string().nullish(),
    uploader: z.string().nullish(),
    channel: z.string().nullish(),
    album: z.string().nullish(),
    thumbnail: z.string().nullish(),
    thumbnails: z
      .array(z.object({ url: z.string().nullish() }).passthrough())
      .nullish(),
  })
  .passthrough();

const probeJsonSchema = z
  .object({
    format: z
      .object({
        format_name: z.string().optional(),
        duration: z.string().optional(),
        bit_rate: z.string().optional(),
      })
      .passthrough()
      .optional(),
    streams: z
      .array(
        z
          .object({
            codec_type: z.string().optional(),
            codec_name: z.string().optional(),
            bit_rate: z.string().optional(),
            duration: z.string().optional(),
            width: z.number().optional(),
            height: z.number().optional(),
          })
          .passthrough(),
      )
      .default([]),
  })
  .passthrough();

interface DownloadedAudio {
  filePath: string;
  extension: string;
}

interface TranscodeResult {
  outputPath: string;
  outputExtension: string;
}

interface ProbeResult {
  durationSec: number;
  bitrateKbps: number | null;
  codec: string | null;
  formatName: string | null;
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

async function runMediaTool(
  command: string,
  args: string[],
  signal: AbortSignal,
  errorCode: string,
  label: string,
  handlers?: Pick<RunProcessOptions, 'onStdoutLine' | 'onStderrLine'>,
): Promise<RunProcessResult> {
  try {
    return await runProcess(command, args, {
      signal,
      ...(handlers ?? {}),
    });
  } catch (error) {
    if (signal.aborted || isAbortError(error)) throw error;
    const message = error instanceof Error ? error.message : 'unknown error';
    throw new AppError(502, errorCode, `${label} failed to start: ${message}`);
  }
}

function pickThumbnailUrl(info: z.infer<typeof rawMetadataSchema>): string | null {
  const candidates = [
    info.thumbnail,
    ...(info.thumbnails?.map((entry) => entry.url).reverse() ?? []),
  ];
  for (const candidate of candidates) {
    if (typeof candidate !== 'string' || !candidate) continue;
    try {
      const parsed = new URL(candidate);
      if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
        return parsed.toString();
      }
    } catch {
      // Ignore malformed thumbnail entries and try the next candidate.
    }
  }
  return null;
}

interface FetchedMetadata {
  sourceId: string;
  title: string;
  artist: string;
  album: string;
  thumbnailUrl: string | null;
}

async function fetchMetadata(
  config: AppConfig,
  url: string,
  signal: AbortSignal,
): Promise<FetchedMetadata> {
  const result = await runMediaTool(
    config.ytDlpBin,
    ['--dump-single-json', '--no-playlist', '--skip-download', '--no-warnings', url],
    signal,
    'YT_DLP_FAILED',
    'yt-dlp metadata fetch',
  );
  if (result.code !== 0) {
    throw new AppError(
      502,
      'YT_DLP_FAILED',
      toolErrorSummary('yt-dlp metadata fetch failed', result.stderr, result.stdout),
    );
  }

  let raw: unknown;
  try {
    raw = JSON.parse(result.stdout.trim());
  } catch {
    throw new AppError(502, 'YT_DLP_FAILED', 'yt-dlp returned invalid metadata JSON');
  }

  const parsed = rawMetadataSchema.safeParse(raw);
  if (!parsed.success) {
    throw new AppError(502, 'YT_DLP_FAILED', 'yt-dlp metadata is missing required fields');
  }
  const info = parsed.data;
  const sourceId = info.id.trim();
  if (!sourceId) {
    throw new AppError(502, 'YT_DLP_FAILED', 'yt-dlp metadata is missing a video id');
  }

  const title = cleanText(info.title) || cleanText(info.track) || 'Untitled';
  const artist =
    cleanText(info.artist) ||
    cleanText(info.creator) ||
    cleanText(info.uploader) ||
    cleanText(info.channel);
  const album = cleanText(info.album);

  return {
    sourceId,
    title,
    artist,
    album,
    thumbnailUrl: pickThumbnailUrl(info),
  };
}

async function downloadAudio(
  config: AppConfig,
  url: string,
  tmpDir: string,
  signal: AbortSignal,
  onProgress: (percent: number) => void,
): Promise<DownloadedAudio> {
  const template = path.join(tmpDir, 'source.%(ext)s');
  const parseProgress = (line: string): void => {
    const match = /\[download\]\s+(\d+(?:\.\d+)?)%/.exec(line);
    if (!match?.[1]) return;
    const percent = Number(match[1]);
    if (Number.isFinite(percent)) {
      onProgress(Math.max(0, Math.min(100, percent)));
    }
  };

  const result = await runMediaTool(
    config.ytDlpBin,
    [
      '--no-playlist',
      '--no-warnings',
      '--newline',
      '--no-part',
      '-f',
      'bestaudio/best',
      '-o',
      template,
      url,
    ],
    signal,
    'YT_DLP_FAILED',
    'yt-dlp download',
    { onStdoutLine: parseProgress, onStderrLine: parseProgress },
  );

  if (result.code !== 0) {
    throw new AppError(
      502,
      'YT_DLP_FAILED',
      toolErrorSummary('yt-dlp download failed', result.stderr, result.stdout),
    );
  }

  const entries = await fs.readdir(tmpDir, { withFileTypes: true });
  const candidates = entries.filter(
    (entry) =>
      entry.isFile() &&
      !entry.name.endsWith('.part') &&
      /^source\.[a-zA-Z0-9]{1,8}$/.test(entry.name),
  );
  if (candidates.length === 0) {
    throw new AppError(502, 'YT_DLP_FAILED', 'yt-dlp did not produce an audio file');
  }
  if (candidates.length > 1) {
    throw new AppError(502, 'YT_DLP_FAILED', 'yt-dlp produced multiple audio files');
  }
  const fileName = candidates[0]!.name;
  const extension = fileName.split('.').pop()?.toLowerCase() ?? '';
  if (!/^[a-z0-9]{1,8}$/.test(extension)) {
    throw new AppError(502, 'YT_DLP_FAILED', 'yt-dlp produced an unsupported file extension');
  }
  const filePath = path.join(tmpDir, fileName);
  const stat = await fs.stat(filePath);
  if (stat.size <= 0) {
    throw new AppError(502, 'YT_DLP_FAILED', 'yt-dlp produced an empty audio file');
  }
  return { filePath, extension };
}

async function probeMedia(
  ffprobeBin: string,
  filePath: string,
  signal: AbortSignal,
): Promise<ProbeResult> {
  const result = await runMediaTool(
    ffprobeBin,
    ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', filePath],
    signal,
    'FFPROBE_FAILED',
    'ffprobe',
  );
  if (result.code !== 0) {
    throw new AppError(
      502,
      'FFPROBE_FAILED',
      toolErrorSummary('ffprobe failed', result.stderr, result.stdout),
    );
  }

  let raw: unknown;
  try {
    raw = JSON.parse(result.stdout.trim());
  } catch {
    throw new AppError(502, 'FFPROBE_FAILED', 'ffprobe returned invalid JSON');
  }
  const parsed = probeJsonSchema.safeParse(raw);
  if (!parsed.success) {
    throw new AppError(502, 'FFPROBE_FAILED', 'ffprobe returned an unexpected payload');
  }

  const audioStream = parsed.data.streams.find((stream) => stream.codec_type === 'audio');
  const format = parsed.data.format ?? {};
  const durationRaw = Number(format.duration ?? audioStream?.duration);
  const durationSec =
    Number.isFinite(durationRaw) && durationRaw > 0
      ? Math.round(durationRaw * 1000) / 1000
      : 0;
  const bitrateRaw = Number(audioStream?.bit_rate ?? format.bit_rate);
  const bitrateKbps =
    Number.isFinite(bitrateRaw) && bitrateRaw > 0 ? Math.round(bitrateRaw / 1000) : null;

  return {
    durationSec,
    bitrateKbps,
    codec: audioStream?.codec_name ?? null,
    formatName: format.format_name ?? null,
  };
}

async function transcodeAudio(
  config: AppConfig,
  sourcePath: string,
  sourceExtension: string,
  preset: z.infer<typeof importPayloadSchema>['preset'],
  sourceDurationSec: number,
  tmpDir: string,
  signal: AbortSignal,
  onProgress: (percent: number) => void,
): Promise<TranscodeResult> {
  const spec = MEDIA_PRESET_SPECS[preset];
  const outputExtension =
    preset === 'copy' ? sourceExtension : (spec.extension ?? sourceExtension);
  const outputPath = path.join(tmpDir, `audio.${outputExtension}`);
  let lastPercent = -1;

  const result = await runMediaTool(
    config.ffmpegBin,
    [
      '-y',
      '-hide_banner',
      '-loglevel',
      'error',
      '-progress',
      'pipe:1',
      '-nostats',
      '-i',
      sourcePath,
      '-vn',
      ...spec.ffmpegAudioArgs,
      outputPath,
    ],
    signal,
    'FFMPEG_FAILED',
    'ffmpeg transcode',
    {
      onStdoutLine: (line) => {
        const match = /^(?:out_time_us|out_time_ms)=(\d+)$/.exec(line.trim());
        if (!match?.[1] || sourceDurationSec <= 0) return;
        const seconds = Number(match[1]) / 1_000_000;
        if (!Number.isFinite(seconds)) return;
        const percent = Math.max(
          0,
          Math.min(99, Math.floor((seconds / sourceDurationSec) * 100)),
        );
        if (percent !== lastPercent) {
          lastPercent = percent;
          onProgress(percent);
        }
      },
    },
  );

  if (result.code !== 0) {
    throw new AppError(
      502,
      'FFMPEG_FAILED',
      toolErrorSummary('ffmpeg transcode failed', result.stderr, result.stdout),
    );
  }
  const stat = await fs.stat(outputPath).catch(() => null);
  if (!stat || stat.size <= 0) {
    throw new AppError(502, 'FFMPEG_FAILED', 'ffmpeg did not produce an output file');
  }
  return { outputPath, outputExtension };
}

async function hashAndSize(
  filePath: string,
  signal: AbortSignal,
): Promise<{ sha256: string; sizeBytes: number }> {
  throwIfAborted(signal);
  const stat = await fs.stat(filePath);
  const hash = crypto.createHash('sha256');
  const stream = createReadStream(filePath);
  try {
    for await (const chunk of stream) {
      throwIfAborted(signal);
      hash.update(chunk as Buffer);
    }
  } catch (error) {
    stream.destroy();
    throw error;
  }
  return { sha256: hash.digest('hex'), sizeBytes: stat.size };
}

function coverExtension(
  contentType: string | null,
  sourceUrl: string,
): string {
  const type = (contentType ?? '').split(';')[0]?.trim().toLowerCase() ?? '';
  const byType: Record<string, string> = {
    'image/png': 'png',
    'image/jpeg': 'jpg',
    'image/jpg': 'jpg',
    'image/webp': 'webp',
    'image/gif': 'gif',
    'image/bmp': 'bmp',
  };
  const fromType = byType[type];
  if (fromType) return fromType;

  try {
    const extension = path.extname(new URL(sourceUrl).pathname).slice(1).toLowerCase();
    if (/^[a-z0-9]{1,5}$/.test(extension)) return extension;
  } catch {
    // Fall through to the safe default below.
  }
  return 'jpg';
}

const THUMBNAIL_HOST_SUFFIXES = [
  'ytimg.com',
  'googleusercontent.com',
  'ggpht.com',
] as const;

const MAX_THUMBNAIL_REDIRECTS = 3;

function isAllowedThumbnailHost(hostname: string, allowLoopback: boolean): boolean {
  const host = hostname.toLowerCase();
  if (allowLoopback && (host === '127.0.0.1' || host === 'localhost' || host === '::1')) {
    return true;
  }
  return THUMBNAIL_HOST_SUFFIXES.some(
    (suffix) => host === suffix || host.endsWith(`.${suffix}`),
  );
}

function validateThumbnailUrl(raw: string, allowLoopback: boolean): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new AppError(502, 'COVER_FAILED', 'Cover URL is invalid');
  }
  const loopback =
    url.hostname === '127.0.0.1' ||
    url.hostname === 'localhost' ||
    url.hostname === '::1';
  if (url.protocol !== 'https:' && !(allowLoopback && loopback && url.protocol === 'http:')) {
    throw new AppError(502, 'COVER_FAILED', 'Cover URL must use HTTPS');
  }
  if (url.username || url.password) {
    throw new AppError(502, 'COVER_FAILED', 'Cover URL must not include credentials');
  }
  if (!isAllowedThumbnailHost(url.hostname, allowLoopback)) {
    throw new AppError(502, 'COVER_FAILED', 'Cover URL host is not allowed');
  }
  return url;
}

async function fetchThumbnailResponse(
  thumbnailUrl: string,
  allowLoopback: boolean,
  signal: AbortSignal,
): Promise<Response> {
  let currentUrl = validateThumbnailUrl(thumbnailUrl, allowLoopback);
  for (let redirects = 0; redirects <= MAX_THUMBNAIL_REDIRECTS; redirects += 1) {
    const response = await fetch(currentUrl, {
      signal,
      redirect: 'manual',
    });
    const location = response.headers.get('location');
    if (
      response.status >= 300 &&
      response.status < 400 &&
      location &&
      redirects < MAX_THUMBNAIL_REDIRECTS
    ) {
      currentUrl = validateThumbnailUrl(new URL(location, currentUrl).toString(), allowLoopback);
      continue;
    }
    return response;
  }
  throw new AppError(502, 'COVER_FAILED', 'Too many cover redirects');
}

async function downloadThumbnail(
  thumbnailUrl: string,
  tmpDir: string,
  signal: AbortSignal,
  allowLoopback: boolean,
): Promise<string> {
  const controller = new AbortController();
  const onAbort = (): void => controller.abort();
  signal.addEventListener('abort', onAbort, { once: true });
  const timer = setTimeout(() => controller.abort(), COVER_DOWNLOAD_TIMEOUT_MS);
  timer.unref();

  try {
    let response: Response;
    try {
      response = await fetchThumbnailResponse(
        thumbnailUrl,
        allowLoopback,
        controller.signal,
      );
    } catch (error) {
      if (error instanceof AppError) throw error;
      if (signal.aborted) throw createAbortError();
      if (controller.signal.aborted) {
        throw new AppError(502, 'COVER_FAILED', 'Cover download timed out');
      }
      const message = error instanceof Error ? error.message : 'network error';
      throw new AppError(502, 'COVER_FAILED', `Cover download failed: ${message}`);
    }
    if (!response.ok) {
      throw new AppError(
        502,
        'COVER_FAILED',
        `Cover download failed with status ${response.status}`,
      );
    }

    const contentLengthHeader = response.headers.get('content-length');
    const contentLength = contentLengthHeader ? Number(contentLengthHeader) : 0;
    if (Number.isFinite(contentLength) && contentLength > MAX_COVER_BYTES) {
      throw new AppError(502, 'COVER_FAILED', 'Cover image is too large');
    }

    const buffer = Buffer.from(await response.arrayBuffer());
    if (buffer.length === 0) {
      throw new AppError(502, 'COVER_FAILED', 'Cover image is empty');
    }
    if (buffer.length > MAX_COVER_BYTES) {
      throw new AppError(502, 'COVER_FAILED', 'Cover image is too large');
    }

    const extension = coverExtension(
      response.headers.get('content-type'),
      thumbnailUrl,
    );
    const coverSourcePath = path.join(tmpDir, `cover-source.${extension}`);
    await fs.writeFile(coverSourcePath, buffer);
    return coverSourcePath;
  } finally {
    clearTimeout(timer);
    signal.removeEventListener('abort', onAbort);
  }
}

async function convertCoverToWebp(
  config: AppConfig,
  coverSourcePath: string,
  tmpDir: string,
  signal: AbortSignal,
): Promise<string> {
  const outputPath = path.join(tmpDir, 'cover.webp');
  const result = await runMediaTool(
    config.ffmpegBin,
    [
      '-y',
      '-hide_banner',
      '-loglevel',
      'error',
      '-i',
      coverSourcePath,
      '-vf',
      COVER_SCALE_FILTER,
      '-frames:v',
      '1',
      '-c:v',
      'libwebp',
      '-quality',
      '80',
      outputPath,
    ],
    signal,
    'COVER_FAILED',
    'ffmpeg cover conversion',
  );
  if (result.code !== 0) {
    throw new AppError(
      502,
      'COVER_FAILED',
      toolErrorSummary('ffmpeg cover conversion failed', result.stderr, result.stdout),
    );
  }
  const stat = await fs.stat(outputPath).catch(() => null);
  if (!stat || stat.size <= 0) {
    throw new AppError(502, 'COVER_FAILED', 'ffmpeg did not produce a WebP cover');
  }
  return outputPath;
}

// Guards against two concurrent import jobs for the same source in one
// process (for example, before either has committed its Track document).
const activeSourceImports = new Set<string>();

export function createImportJobHandler(deps: { config: AppConfig }): JobHandler {
  const { config } = deps;

  return async ({ jobId, payload, signal, report }) => {
    const parsedPayload = importPayloadSchema.safeParse(payload);
    if (!parsedPayload.success) {
      throw new AppError(400, 'INVALID_JOB_PAYLOAD', 'Invalid import job payload');
    }
    const { url, preset } = parsedPayload.data;

    const tmpDir = path.join(config.storageDir, 'tmp', jobId);
    const audioDestDir = path.join(config.storageDir, 'tracks');
    const coverDestDir = path.join(config.storageDir, 'covers');
    const trackId = new Types.ObjectId();

    let committedAudioPath: string | null = null;
    let committedCoverPath: string | null = null;
    let committed = false;
    let reservedSourceId: string | null = null;

    let progressChain: Promise<void> = Promise.resolve();
    const queueProgress = (stage: ReportableJobStage, percent: number): void => {
      const value = Math.max(0, Math.min(100, percent));
      progressChain = progressChain.then(() => report(stage, value));
    };

    try {
      await ensureStorageDirs(config.storageDir);
      await fs.mkdir(tmpDir, { recursive: true });
      throwIfAborted(signal);

      await report('downloading', 0, 'Fetching video metadata');
      const metadata = await fetchMetadata(config, url, signal);
      throwIfAborted(signal);

      const existing = await TrackModel.findOne({ sourceId: metadata.sourceId })
        .select({ _id: 1 })
        .lean()
        .exec();
      if (existing) {
        throw new AppError(
          409,
          'TRACK_ALREADY_EXISTS',
          'This track is already in your library',
          { trackId: existing._id.toString() },
        );
      }
      if (activeSourceImports.has(metadata.sourceId)) {
        throw new AppError(
          409,
          'IMPORT_IN_PROGRESS',
          'This track is already being downloaded',
        );
      }
      activeSourceImports.add(metadata.sourceId);
      reservedSourceId = metadata.sourceId;

      const source = await downloadAudio(config, url, tmpDir, signal, (percent) => {
        queueProgress('downloading', percent);
      });
      await progressChain;
      await report('downloading', 100);
      throwIfAborted(signal);

      const sourceProbe = await probeMedia(config.ffprobeBin, source.filePath, signal);
      if (!sourceProbe.codec) {
        throw new AppError(422, 'NO_AUDIO_STREAM', 'Source has no audio stream');
      }
      if (preset === 'copy' && !isCopyCompatible(source.extension, sourceProbe.codec)) {
        throw new AppError(
          422,
          'INCOMPATIBLE_COPY',
          `Cannot copy ${sourceProbe.codec} audio into .${source.extension} container`,
        );
      }

      await report('transcoding', 0, 'Transcoding audio');
      const transcode = await transcodeAudio(
        config,
        source.filePath,
        source.extension,
        preset,
        sourceProbe.durationSec,
        tmpDir,
        signal,
        (percent) => {
          queueProgress('transcoding', percent);
        },
      );
      await progressChain;
      await report('transcoding', 100);
      throwIfAborted(signal);

      const outputProbe = await probeMedia(config.ffprobeBin, transcode.outputPath, signal);
      if (!outputProbe.codec) {
        throw new AppError(502, 'FFPROBE_FAILED', 'Transcoded file has no audio stream');
      }
      const { sha256, sizeBytes } = await hashAndSize(transcode.outputPath, signal);

      let coverTmpPath: string | null = null;
      if (metadata.thumbnailUrl) {
        const coverSourcePath = await downloadThumbnail(
          metadata.thumbnailUrl,
          tmpDir,
          signal,
          config.nodeEnv === 'test',
        );
        throwIfAborted(signal);
        coverTmpPath = await convertCoverToWebp(config, coverSourcePath, tmpDir, signal);
      }
      throwIfAborted(signal);

      const spec = MEDIA_PRESET_SPECS[preset];
      const outputFormat = spec.format ?? source.extension;
      const audioFileName = `${trackId.toString()}.${transcode.outputExtension}`;
      const audioDestPath = path.join(audioDestDir, audioFileName);
      await fs.rename(transcode.outputPath, audioDestPath);
      committedAudioPath = audioDestPath;

      let coverFileName: string | null = null;
      if (coverTmpPath) {
        coverFileName = `${trackId.toString()}.webp`;
        const coverDestPath = path.join(coverDestDir, coverFileName);
        await fs.rename(coverTmpPath, coverDestPath);
        committedCoverPath = coverDestPath;
      }

      const durationSec =
        outputProbe.durationSec > 0 ? outputProbe.durationSec : sourceProbe.durationSec;

      await TrackModel.create({
        _id: trackId,
        title: metadata.title,
        artist: metadata.artist,
        album: metadata.album,
        durationSec,
        format: outputFormat,
        bitrateKbps: outputProbe.bitrateKbps,
        sizeBytes,
        sha256,
        sourceUrl: url,
        sourceId: metadata.sourceId,
        preset,
        localFile: audioFileName,
        gridfsAudioId: null,
        localCoverFile: coverFileName,
        gridfsCoverId: null,
        coverMime: coverFileName ? 'image/webp' : null,
        storageState: 'local_only',
        categoryIds: [],
      });
      await recordDownload(metadata.sourceId, metadata.title);
      committed = true;

      const trackIdString = trackId.toString();
      return { trackId: trackIdString, result: { trackId: trackIdString } };
    } catch (error) {
      if (!committed) {
        if (committedAudioPath) {
          await fs.rm(committedAudioPath, { force: true }).catch(() => undefined);
        }
        if (committedCoverPath) {
          await fs.rm(committedCoverPath, { force: true }).catch(() => undefined);
        }
        await TrackModel.deleteOne({ _id: trackId }).catch(() => undefined);
      }
      throw error;
    } finally {
      if (reservedSourceId) activeSourceImports.delete(reservedSourceId);
      await progressChain.catch(() => undefined);
      await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
    }
  };
}
