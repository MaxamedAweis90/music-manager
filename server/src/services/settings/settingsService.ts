import fs from 'node:fs/promises';
import path from 'node:path';
import type { AppConfig } from '../../config/env.js';
import { AppError } from '../../errors/AppError.js';
import {
  TRACK_STORAGE_STATES,
  TrackModel,
  type TrackStorageState,
} from '../../models/Track.js';
import { isAbortError, runProcess, type RunProcessResult } from '../media/process.js';
import { getGridFSBucket, type GridFSKind } from '../storage/gridfs.js';

const VERSION_TIMEOUT_CAP_MS = 10_000;
const MAX_TOOL_OUTPUT_BYTES = 512 * 1024;

export interface YtDlpVersionInfo {
  available: boolean;
  version: string | null;
  error: string | null;
  checkedAt: string;
}

export interface StorageUsage {
  local: {
    audioBytes: number;
    coverBytes: number;
    totalBytes: number;
    audioFiles: number;
    coverFiles: number;
  };
  gridfs: {
    audioBytes: number;
    coverBytes: number;
    totalBytes: number;
    audioFiles: number;
    coverFiles: number;
  };
  tracks: {
    total: number;
    byState: Record<TrackStorageState, number>;
  };
}

export interface SettingsStatus {
  ytDlp: YtDlpVersionInfo;
  storage: StorageUsage;
}

export interface YtDlpUpdateResult {
  success: boolean;
  exitCode: number;
  output: string;
  version: string | null;
  available: boolean;
  checkedAt: string;
}

type TimedProcessResult =
  | { kind: 'completed'; result: RunProcessResult }
  | { kind: 'timeout' }
  | { kind: 'spawn-error'; message: string };

async function runProcessWithTimeout(
  command: string,
  args: string[],
  timeoutMs: number,
): Promise<TimedProcessResult> {
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  timer.unref?.();

  try {
    const result = await runProcess(command, args, {
      signal: controller.signal,
      maxOutputBytes: MAX_TOOL_OUTPUT_BYTES,
    });
    return { kind: 'completed', result };
  } catch (error) {
    if (timedOut || isAbortError(error)) return { kind: 'timeout' };
    return {
      kind: 'spawn-error',
      message: error instanceof Error ? error.message : 'unknown error',
    };
  } finally {
    clearTimeout(timer);
  }
}

function summarizeOutput(result: RunProcessResult): string {
  const lines = `${result.stderr}\n${result.stdout}`
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  const tail = lines.slice(-3).join(' | ');
  return tail ? tail.slice(0, 500) : 'yt-dlp command failed';
}

export async function getYtDlpVersion(config: AppConfig): Promise<YtDlpVersionInfo> {
  const timeoutMs = Math.min(config.ytDlpTimeoutMs, VERSION_TIMEOUT_CAP_MS);
  const outcome = await runProcessWithTimeout(config.ytDlpBin, ['--version'], timeoutMs);
  const checkedAt = new Date().toISOString();

  if (outcome.kind === 'timeout') {
    return {
      available: false,
      version: null,
      error: `yt-dlp --version timed out after ${timeoutMs}ms`,
      checkedAt,
    };
  }
  if (outcome.kind === 'spawn-error') {
    return {
      available: false,
      version: null,
      error: `yt-dlp could not be started: ${outcome.message}`,
      checkedAt,
    };
  }
  if (outcome.result.code !== 0) {
    return {
      available: false,
      version: null,
      error: summarizeOutput(outcome.result),
      checkedAt,
    };
  }
  const version = outcome.result.stdout.trim().split(/\r?\n/)[0]?.trim() ?? '';
  if (!version) {
    return {
      available: false,
      version: null,
      error: 'yt-dlp did not report a version',
      checkedAt,
    };
  }
  return { available: true, version, error: null, checkedAt };
}

export async function updateYtDlp(config: AppConfig): Promise<YtDlpUpdateResult> {
  const timeoutMs = config.ytDlpTimeoutMs;
  const outcome = await runProcessWithTimeout(config.ytDlpBin, ['-U'], timeoutMs);

  if (outcome.kind === 'timeout') {
    throw new AppError(
      504,
      'YT_DLP_UPDATE_TIMEOUT',
      `yt-dlp update timed out after ${timeoutMs}ms`,
    );
  }
  if (outcome.kind === 'spawn-error') {
    throw new AppError(
      502,
      'YT_DLP_UPDATE_FAILED',
      `yt-dlp update failed to start: ${outcome.message}`,
    );
  }

  const output = [outcome.result.stdout.trim(), outcome.result.stderr.trim()]
    .filter(Boolean)
    .join('\n');
  const versionInfo = await getYtDlpVersion(config);
  return {
    success: outcome.result.code === 0,
    exitCode: outcome.result.code,
    output,
    version: versionInfo.version,
    available: versionInfo.available,
    checkedAt: versionInfo.checkedAt,
  };
}

async function sumLocalDirectory(
  dirPath: string,
): Promise<{ bytes: number; files: number }> {
  try {
    const entries = await fs.readdir(dirPath, { withFileTypes: true });
    let bytes = 0;
    let files = 0;
    for (const entry of entries) {
      if (!entry.isFile()) continue;
      try {
        const stat = await fs.stat(path.join(dirPath, entry.name));
        bytes += stat.size;
        files += 1;
      } catch {
        // The file may have been removed while scanning; ignore it.
      }
    }
    return { bytes, files };
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return { bytes: 0, files: 0 };
    throw error;
  }
}

async function sumGridFSBucket(
  kind: GridFSKind,
): Promise<{ bytes: number; files: number }> {
  const files = await getGridFSBucket(kind).find({}).toArray();
  return files.reduce(
    (total, file) => ({
      bytes: total.bytes + (file.length ?? 0),
      files: total.files + 1,
    }),
    { bytes: 0, files: 0 },
  );
}

export async function getStorageUsage(storageDir: string): Promise<StorageUsage> {
  const [localAudio, localCover, gridfsAudio, gridfsCover, stateCounts] =
    await Promise.all([
      sumLocalDirectory(path.join(storageDir, 'tracks')),
      sumLocalDirectory(path.join(storageDir, 'covers')),
      sumGridFSBucket('audio'),
      sumGridFSBucket('cover'),
      Promise.all(
        TRACK_STORAGE_STATES.map((state) =>
          TrackModel.countDocuments({ storageState: state }).exec(),
        ),
      ),
    ]);

  const byState = TRACK_STORAGE_STATES.reduce<Record<TrackStorageState, number>>(
    (accumulator, state, index) => {
      accumulator[state] = stateCounts[index] ?? 0;
      return accumulator;
    },
    { local_only: 0, synced: 0, db_only: 0 },
  );

  return {
    local: {
      audioBytes: localAudio.bytes,
      coverBytes: localCover.bytes,
      totalBytes: localAudio.bytes + localCover.bytes,
      audioFiles: localAudio.files,
      coverFiles: localCover.files,
    },
    gridfs: {
      audioBytes: gridfsAudio.bytes,
      coverBytes: gridfsCover.bytes,
      totalBytes: gridfsAudio.bytes + gridfsCover.bytes,
      audioFiles: gridfsAudio.files,
      coverFiles: gridfsCover.files,
    },
    tracks: {
      total: Object.values(byState).reduce((sum, count) => sum + count, 0),
      byState,
    },
  };
}

export async function getSettingsStatus(config: AppConfig): Promise<SettingsStatus> {
  const [ytDlp, storage] = await Promise.all([
    getYtDlpVersion(config),
    getStorageUsage(config.storageDir),
  ]);
  return { ytDlp, storage };
}
