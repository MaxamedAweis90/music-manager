import fs from 'node:fs/promises';
import path from 'node:path';
import { Types } from 'mongoose';
import { z } from 'zod';
import { AppError } from '../../errors/AppError.js';
import { PlaylistModel } from '../../models/Playlist.js';
import { recordDeletedTrack } from '../media/downloadHistory.js';
import { TrackModel, type TrackDoc, type TrackStorageState } from '../../models/Track.js';
import type { JobHandler, JobHandlerResult } from '../jobs/jobQueue.js';
import { isAbortError, throwIfAborted } from '../media/process.js';
import { ensureStorageDirs } from '../../utils/filesystem.js';
import {
  deleteGridFSFile,
  downloadGridFSToFile,
  getGridFSFileInfo,
  hashGridFSFile,
  parseGridFSMetadata,
  uploadFileToGridFS,
} from './gridfs.js';
import {
  hashLocalFile,
  resolveInsideDirectory,
  statRegularFile,
} from './localFiles.js';
import {
  invalidTransitionError,
  isActionAllowed,
  planStorageAction,
  type StorageAction,
} from './stateMachine.js';

const syncPayloadSchema = z
  .object({
    trackId: z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid id'),
  })
  .strict();

const AUDIO_EXTENSIONS_BY_FORMAT: Record<string, string> = {
  mp3: 'mp3',
  opus: 'opus',
  ogg: 'ogg',
  oga: 'oga',
  m4a: 'm4a',
  mp4: 'mp4',
  aac: 'aac',
  webm: 'webm',
  flac: 'flac',
  wav: 'wav',
};

const COVER_EXTENSIONS_BY_MIME: Record<string, string> = {
  'image/webp': 'webp',
  'image/png': 'png',
  'image/jpeg': 'jpg',
  'image/jpg': 'jpg',
};

function verificationFailed(message: string): AppError {
  return new AppError(409, 'STORAGE_VERIFICATION_FAILED', message);
}

async function hashGridFSForVerification(
  kind: 'audio' | 'cover',
  id: Types.ObjectId,
  signal: AbortSignal | undefined,
  failureMessage: string,
): Promise<{ sha256: string; sizeBytes: number }> {
  try {
    return await hashGridFSFile(kind, id, signal);
  } catch (error) {
    if (signal?.aborted || isAbortError(error)) throw error;
    throw verificationFailed(failureMessage);
  }
}

function trackNotFound(): AppError {
  return new AppError(404, 'TRACK_NOT_FOUND', 'Track not found');
}

function audioNotFound(): AppError {
  return new AppError(404, 'TRACK_AUDIO_NOT_FOUND', 'Audio file not found');
}

function trackIdOf(value: string): Types.ObjectId {
  return new Types.ObjectId(value);
}

function isSafeFileName(value: string | null | undefined): value is string {
  if (!value) return false;
  if (value === '.' || value === '..' || value.startsWith('.')) return false;
  if (value.includes('/') || value.includes('\\') || value.includes('\0')) return false;
  return true;
}

function safeFileName(candidate: string | null | undefined, fallback: string): string {
  return isSafeFileName(candidate) ? candidate : fallback;
}

function extensionOf(fileName: string | null | undefined): string {
  if (!fileName) return '';
  return path.extname(fileName).slice(1).toLowerCase();
}

function audioFileExtension(track: Pick<TrackDoc, 'format' | 'localFile'>): string {
  const format = track.format.trim().toLowerCase();
  if (AUDIO_EXTENSIONS_BY_FORMAT[format]) return AUDIO_EXTENSIONS_BY_FORMAT[format];
  if (/^[a-z0-9]{1,8}$/.test(format)) return format;
  const fromLocal = extensionOf(track.localFile);
  if (/^[a-z0-9]{1,8}$/.test(fromLocal)) return fromLocal;
  return 'bin';
}

function coverFileExtension(track: Pick<TrackDoc, 'coverMime' | 'localCoverFile'>): string {
  const mime = track.coverMime?.split(';')[0]?.trim().toLowerCase() ?? '';
  if (COVER_EXTENSIONS_BY_MIME[mime]) return COVER_EXTENSIONS_BY_MIME[mime];
  const fromLocal = extensionOf(track.localCoverFile);
  if (/^[a-z0-9]{1,8}$/.test(fromLocal)) return fromLocal;
  return 'webp';
}

function mimeForCoverExtension(extension: string): string | null {
  const normalized = extension.toLowerCase();
  for (const [mime, ext] of Object.entries(COVER_EXTENSIONS_BY_MIME)) {
    if (ext === normalized) return mime === 'image/jpg' ? 'image/jpeg' : mime;
  }
  return null;
}

async function findTrackOrThrow(trackId: string): Promise<TrackDoc> {
  const track = await TrackModel.findById(trackIdOf(trackId)).exec();
  if (!track) throw trackNotFound();
  return track;
}

interface LocalAudioVerification {
  filePath: string;
  sha256: string;
  sizeBytes: number;
}

async function verifyLocalAudio(
  storageDir: string,
  track: TrackDoc,
  signal?: AbortSignal,
): Promise<LocalAudioVerification> {
  if (!track.localFile) throw audioNotFound();
  const filePath = resolveInsideDirectory(path.join(storageDir, 'tracks'), track.localFile);
  const stat = filePath ? await statRegularFile(filePath) : null;
  if (!filePath || !stat) throw audioNotFound();

  const hash = await hashLocalFile(filePath, signal);
  if (hash.sizeBytes !== track.sizeBytes || hash.sha256 !== track.sha256) {
    throw verificationFailed('Local audio does not match the track checksum');
  }
  return { filePath, ...hash };
}

interface LocalCoverInfo {
  filePath: string;
  sha256: string;
  sizeBytes: number;
}

async function inspectLocalCover(
  storageDir: string,
  track: TrackDoc,
  signal?: AbortSignal,
): Promise<LocalCoverInfo | null> {
  if (!track.localCoverFile) return null;
  const filePath = resolveInsideDirectory(path.join(storageDir, 'covers'), track.localCoverFile);
  if (!filePath) return null;
  const stat = await statRegularFile(filePath);
  if (!stat) return null;
  const hash = await hashLocalFile(filePath, signal);
  return { filePath, ...hash };
}

function assertCoverMetadataMatches(
  metadata: ReturnType<typeof parseGridFSMetadata>,
  hash: { sha256: string; sizeBytes: number },
): void {
  if (metadata?.sha256 && metadata.sha256 !== hash.sha256) {
    throw verificationFailed('GridFS cover checksum does not match its metadata');
  }
  if (metadata?.size !== undefined && metadata.size !== hash.sizeBytes) {
    throw verificationFailed('GridFS cover size does not match its metadata');
  }
}

async function performPush(
  storageDir: string,
  trackId: string,
  signal?: AbortSignal,
): Promise<TrackDoc> {
  let track = await findTrackOrThrow(trackId);
  const plan = planStorageAction(track.storageState, 'push');
  if (!plan) throw invalidTransitionError(track.storageState, 'push');
  if (plan.every((step) => step.noop)) return track;

  const localAudio = await verifyLocalAudio(storageDir, track, signal);
  const localCover = await inspectLocalCover(storageDir, track, signal);
  throwIfAborted(signal);

  let uploadedAudioId: Types.ObjectId | null = null;
  let uploadedCoverId: Types.ObjectId | null = null;
  let committed = false;

  try {
    const audioFilename = safeFileName(
      track.localFile,
      `${track._id.toString()}.${audioFileExtension(track)}`,
    );
    uploadedAudioId = await uploadFileToGridFS('audio', localAudio.filePath, {
      filename: audioFilename,
      metadata: {
        trackId,
        sha256: track.sha256,
        size: track.sizeBytes,
        kind: 'audio',
      },
    });

    if (localCover) {
      const coverFilename = safeFileName(
        track.localCoverFile,
        `${track._id.toString()}.${coverFileExtension(track)}`,
      );
      uploadedCoverId = await uploadFileToGridFS('cover', localCover.filePath, {
        filename: coverFilename,
        metadata: {
          trackId,
          sha256: localCover.sha256,
          size: localCover.sizeBytes,
          kind: 'cover',
        },
      });
    }

    throwIfAborted(signal);
    const verifiedAudio = await hashGridFSForVerification(
      'audio',
      uploadedAudioId,
      signal,
      'GridFS audio could not be read for verification after upload',
    );
    if (
      verifiedAudio.sizeBytes !== track.sizeBytes ||
      verifiedAudio.sha256 !== track.sha256
    ) {
      throw verificationFailed('GridFS audio failed checksum verification after upload');
    }

    if (uploadedCoverId && localCover) {
      const verifiedCover = await hashGridFSForVerification(
        'cover',
        uploadedCoverId,
        signal,
        'GridFS cover could not be read for verification after upload',
      );
      if (
        verifiedCover.sizeBytes !== localCover.sizeBytes ||
        verifiedCover.sha256 !== localCover.sha256
      ) {
        throw verificationFailed('GridFS cover failed checksum verification after upload');
      }
      const coverInfo = await getGridFSFileInfo('cover', uploadedCoverId);
      assertCoverMetadataMatches(
        parseGridFSMetadata(coverInfo?.metadata),
        verifiedCover,
      );
    }

    throwIfAborted(signal);
    await TrackModel.updateOne(
      { _id: track._id },
      {
        $set: {
          gridfsAudioId: uploadedAudioId,
          gridfsCoverId: uploadedCoverId,
          localCoverFile: localCover ? track.localCoverFile : null,
          coverMime: localCover ? track.coverMime : null,
          storageState: 'synced',
        },
      },
    ).exec();
    committed = true;
    track = await findTrackOrThrow(trackId);
    return track;
  } catch (error) {
    if (!committed) {
      if (uploadedCoverId) {
        await deleteGridFSFile('cover', uploadedCoverId).catch(() => false);
      }
      if (uploadedAudioId) {
        await deleteGridFSFile('audio', uploadedAudioId).catch(() => false);
      }
    }
    throw error;
  }
}

async function performPull(
  storageDir: string,
  trackId: string,
  jobId: string,
  signal?: AbortSignal,
): Promise<TrackDoc> {
  const track = await findTrackOrThrow(trackId);
  const plan = planStorageAction(track.storageState, 'pull');
  if (!plan) throw invalidTransitionError(track.storageState, 'pull');
  if (plan.every((step) => step.noop)) return track;

  if (!track.gridfsAudioId) throw audioNotFound();
  const audioInfo = await getGridFSFileInfo('audio', track.gridfsAudioId);
  if (!audioInfo) throw audioNotFound();

  const tmpDir = path.join(storageDir, 'tmp', jobId);
  const tracksDir = path.join(storageDir, 'tracks');
  const coversDir = path.join(storageDir, 'covers');
  await ensureStorageDirs(storageDir);
  await fs.mkdir(tmpDir, { recursive: true });

  let committedAudioPath: string | null = null;
  let committedCoverPath: string | null = null;
  let committed = false;

  try {
    const audioTmpPath = path.join(tmpDir, `audio.${audioFileExtension(track)}`);
    await downloadGridFSToFile(
      'audio',
      track.gridfsAudioId,
      audioTmpPath,
      signal,
    ).catch((error: unknown) => {
      if (signal?.aborted || isAbortError(error)) throw error;
      throw verificationFailed('Failed to download GridFS audio for pull');
    });
    const audioHash = await hashLocalFile(audioTmpPath, signal);
    if (audioHash.sizeBytes !== track.sizeBytes || audioHash.sha256 !== track.sha256) {
      throw verificationFailed('Downloaded GridFS audio does not match the track checksum');
    }

    let coverTmpPath: string | null = null;
    let coverFileName: string | null = null;
    let coverMime: string | null = track.coverMime;
    if (track.gridfsCoverId) {
      const coverInfo = await getGridFSFileInfo('cover', track.gridfsCoverId);
      if (!coverInfo) {
        throw verificationFailed('GridFS cover file is missing');
      }
      const extension = coverFileExtension({
        coverMime: track.coverMime,
        localCoverFile: coverInfo.filename,
      });
      coverTmpPath = path.join(tmpDir, `cover.${extension}`);
      await downloadGridFSToFile(
        'cover',
        track.gridfsCoverId,
        coverTmpPath,
        signal,
      ).catch((error: unknown) => {
        if (signal?.aborted || isAbortError(error)) throw error;
        throw verificationFailed('Failed to download GridFS cover for pull');
      });
      const coverHash = await hashLocalFile(coverTmpPath, signal);
      if (coverHash.sizeBytes !== coverInfo.length) {
        throw verificationFailed('Downloaded GridFS cover size does not match GridFS');
      }
      assertCoverMetadataMatches(parseGridFSMetadata(coverInfo.metadata), coverHash);
      coverFileName = safeFileName(
        track.localCoverFile ?? coverInfo.filename,
        `${track._id.toString()}.${extension}`,
      );
      if (!coverMime) {
        coverMime = mimeForCoverExtension(extensionOf(coverFileName));
      }
    }

    throwIfAborted(signal);
    const audioFileName = safeFileName(
      track.localFile ?? audioInfo.filename,
      `${track._id.toString()}.${audioFileExtension(track)}`,
    );
    const audioDestPath = path.join(tracksDir, audioFileName);
    await fs.rename(audioTmpPath, audioDestPath);
    committedAudioPath = audioDestPath;

    if (coverTmpPath && coverFileName) {
      const coverDestPath = path.join(coversDir, coverFileName);
      await fs.rename(coverTmpPath, coverDestPath);
      committedCoverPath = coverDestPath;
    }

    await TrackModel.updateOne(
      { _id: track._id },
      {
        $set: {
          localFile: audioFileName,
          localCoverFile: coverFileName,
          coverMime: coverFileName ? coverMime : null,
          storageState: 'synced',
        },
      },
    ).exec();
    committed = true;
    return await findTrackOrThrow(trackId);
  } catch (error) {
    if (!committed) {
      if (committedCoverPath) {
        await fs.rm(committedCoverPath, { force: true }).catch(() => undefined);
      }
      if (committedAudioPath) {
        await fs.rm(committedAudioPath, { force: true }).catch(() => undefined);
      }
    }
    throw error;
  } finally {
    await fs.rm(tmpDir, { recursive: true, force: true }).catch(() => undefined);
  }
}

async function verifyGridFSCoverForOffload(
  track: TrackDoc,
  localCover: LocalCoverInfo | null,
  signal?: AbortSignal,
): Promise<void> {
  if (!track.gridfsCoverId) {
    if (localCover) {
      throw verificationFailed('Cover has no GridFS backup to verify before offload');
    }
    return;
  }

  const coverInfo = await getGridFSFileInfo('cover', track.gridfsCoverId);
  if (!coverInfo) {
    throw verificationFailed('GridFS cover file is missing');
  }
  const coverHash = await hashGridFSForVerification(
    'cover',
    track.gridfsCoverId,
    signal,
    'GridFS cover could not be verified before offload',
  );
  if (coverHash.sizeBytes !== coverInfo.length) {
    throw verificationFailed('GridFS cover size does not match the stored file');
  }
  const metadata = parseGridFSMetadata(coverInfo.metadata);
  assertCoverMetadataMatches(metadata, coverHash);

  if (localCover) {
    if (
      localCover.sizeBytes !== coverHash.sizeBytes ||
      localCover.sha256 !== coverHash.sha256
    ) {
      throw verificationFailed('Local cover does not match the GridFS cover checksum');
    }
  }
}

async function performOffload(
  storageDir: string,
  trackId: string,
  jobId: string,
  signal?: AbortSignal,
): Promise<TrackDoc> {
  let track = await findTrackOrThrow(trackId);
  const plan = planStorageAction(track.storageState, 'offload');
  if (!plan) throw invalidTransitionError(track.storageState, 'offload');
  if (plan.every((step) => step.noop)) return track;

  const hasCombinedPush =
    track.storageState === 'local_only' && plan.some((step) => step.action === 'push');
  if (hasCombinedPush) {
    track = await performPush(storageDir, trackId, signal);
  }

  if (track.storageState !== 'synced') {
    throw invalidTransitionError(track.storageState, 'offload');
  }
  if (!track.gridfsAudioId) {
    throw verificationFailed('Track has no GridFS audio to verify before offload');
  }

  const localAudio = await verifyLocalAudio(storageDir, track, signal);
  const gridfsAudioHash = await hashGridFSForVerification(
    'audio',
    track.gridfsAudioId,
    signal,
    'GridFS audio could not be verified before offload',
  );
  if (
    gridfsAudioHash.sizeBytes !== track.sizeBytes ||
    gridfsAudioHash.sha256 !== track.sha256
  ) {
    throw verificationFailed('GridFS audio does not match the track checksum');
  }

  const localCover = await inspectLocalCover(storageDir, track, signal);
  await verifyGridFSCoverForOffload(track, localCover, signal);
  throwIfAborted(signal);

  // Both copies are verified: deleting the local copies cannot lose data.
  await fs.rm(localAudio.filePath, { force: true });
  if (localCover) {
    await fs.rm(localCover.filePath, { force: true });
  }

  await TrackModel.updateOne(
    { _id: track._id },
    {
      $set: {
        localFile: null,
        localCoverFile: null,
        storageState: 'db_only',
      },
    },
  ).exec();
  return findTrackOrThrow(trackId);
}

async function gridfsAudioIsVerified(
  track: TrackDoc,
  id: Types.ObjectId,
): Promise<boolean> {
  const info = await getGridFSFileInfo('audio', id).catch(() => null);
  if (!info) return false;
  if (info.length !== track.sizeBytes) return false;
  const metadata = parseGridFSMetadata(info.metadata);
  if (metadata?.sha256 && metadata.sha256 !== track.sha256) return false;
  const hash = await hashGridFSFile('audio', id).catch(() => null);
  if (!hash) return false;
  return hash.sizeBytes === track.sizeBytes && hash.sha256 === track.sha256;
}

async function gridfsCoverIsVerified(id: Types.ObjectId): Promise<boolean> {
  const info = await getGridFSFileInfo('cover', id).catch(() => null);
  if (!info) return false;
  const metadata = parseGridFSMetadata(info.metadata);
  if (!metadata?.sha256) return true;
  const hash = await hashGridFSFile('cover', id).catch(() => null);
  if (!hash) return false;
  return hash.sizeBytes === info.length && hash.sha256 === metadata.sha256;
}

/**
 * Repairs a track record after a failed sync by inspecting the copies that
 * actually exist and verify against the track checksum. Never deletes files.
 */
export async function reconcileTrackRecord(
  storageDir: string,
  trackId: string,
): Promise<void> {
  const track = await TrackModel.findById(trackIdOf(trackId)).exec();
  if (!track) return;

  let localFile: string | null = null;
  if (track.localFile) {
    const filePath = resolveInsideDirectory(path.join(storageDir, 'tracks'), track.localFile);
    if (filePath) {
      const hash = await hashLocalFile(filePath).catch(() => null);
      if (
        hash &&
        hash.sizeBytes === track.sizeBytes &&
        hash.sha256 === track.sha256
      ) {
        localFile = track.localFile;
      }
    }
  }

  let gridfsAudioId: Types.ObjectId | null = null;
  if (track.gridfsAudioId) {
    if (await gridfsAudioIsVerified(track, track.gridfsAudioId)) {
      gridfsAudioId = track.gridfsAudioId;
    }
  }

  let localCoverFile: string | null = null;
  if (localFile && track.localCoverFile) {
    const coverPath = resolveInsideDirectory(
      path.join(storageDir, 'covers'),
      track.localCoverFile,
    );
    const stat = coverPath ? await statRegularFile(coverPath) : null;
    if (coverPath && stat) localCoverFile = track.localCoverFile;
  }

  let gridfsCoverId: Types.ObjectId | null = null;
  if (gridfsAudioId && track.gridfsCoverId) {
    if (await gridfsCoverIsVerified(track.gridfsCoverId)) {
      gridfsCoverId = track.gridfsCoverId;
    }
  }

  const storageState: TrackStorageState =
    localFile && gridfsAudioId
      ? 'synced'
      : gridfsAudioId
        ? 'db_only'
        : 'local_only';
  const coverMime =
    localCoverFile || gridfsCoverId ? track.coverMime : null;

  await TrackModel.updateOne(
    { _id: track._id },
    {
      $set: {
        localFile,
        localCoverFile,
        gridfsAudioId,
        gridfsCoverId,
        coverMime,
        storageState,
      },
    },
  ).exec();
}

export async function assertTrackStorageAction(
  trackId: string,
  action: StorageAction,
): Promise<void> {
  const track = await TrackModel.findById(trackIdOf(trackId))
    .select({ storageState: 1 })
    .exec();
  if (!track) throw trackNotFound();
  if (!isActionAllowed(track.storageState, action)) {
    throw invalidTransitionError(track.storageState, action);
  }
}

export async function deleteTrackWithFiles(
  storageDir: string,
  trackId: string,
): Promise<void> {
  const track = await findTrackOrThrow(trackId);

  if (track.gridfsAudioId) {
    await deleteGridFSFile('audio', track.gridfsAudioId);
  }
  if (track.gridfsCoverId) {
    await deleteGridFSFile('cover', track.gridfsCoverId);
  }

  if (track.localFile) {
    const audioPath = resolveInsideDirectory(
      path.join(storageDir, 'tracks'),
      track.localFile,
    );
    if (audioPath) await fs.rm(audioPath, { force: true });
  }
  if (track.localCoverFile) {
    const coverPath = resolveInsideDirectory(
      path.join(storageDir, 'covers'),
      track.localCoverFile,
    );
    if (coverPath) await fs.rm(coverPath, { force: true });
  }

  const deleted = await TrackModel.findByIdAndDelete(track._id).exec();
  if (!deleted) throw trackNotFound();
  await recordDeletedTrack({
    sourceId: track.sourceId,
    title: track.title,
    ...(track.createdAt ? { createdAt: track.createdAt } : {}),
  });
  await PlaylistModel.updateMany(
    { trackIds: track._id },
    { $pull: { trackIds: track._id } },
  ).exec();
}

export const STORAGE_JOB_TYPES: Record<
  StorageAction,
  'push_to_db' | 'pull_to_local' | 'offload_local'
> = {
  push: 'push_to_db',
  pull: 'pull_to_local',
  offload: 'offload_local',
};

export async function performTrackStorageAction(
  storageDir: string,
  action: StorageAction,
  trackId: string,
  jobId: string,
  signal?: AbortSignal,
): Promise<TrackDoc> {
  if (action === 'push') {
    return performPush(storageDir, trackId, signal);
  }
  if (action === 'pull') {
    return performPull(storageDir, trackId, jobId, signal);
  }
  return performOffload(storageDir, trackId, jobId, signal);
}

export function createStorageJobHandlers(deps: { storageDir: string }): Record<
  'push_to_db' | 'pull_to_local' | 'offload_local',
  JobHandler
> {
  const { storageDir } = deps;

  const createHandler = (
    action: StorageAction,
  ): JobHandler => {
    return async ({ jobId, payload, signal }): Promise<JobHandlerResult> => {
      const parsed = syncPayloadSchema.safeParse(payload);
      if (!parsed.success) {
        throw new AppError(400, 'INVALID_JOB_PAYLOAD', 'Invalid storage job payload');
      }
      const { trackId } = parsed.data;

      try {
        const track = await performTrackStorageAction(
          storageDir,
          action,
          trackId,
          jobId,
          signal,
        );
        return {
          trackId,
          result: {
            trackId,
            action,
            storageState: track.storageState,
          },
        };
      } catch (error) {
        await reconcileTrackRecord(storageDir, trackId).catch(() => undefined);
        throw error;
      }
    };
  };

  return {
    push_to_db: createHandler('push'),
    pull_to_local: createHandler('pull'),
    offload_local: createHandler('offload'),
  };
}

const bulkSyncPayloadSchema = z
  .object({
    action: z.enum(['push', 'pull', 'offload']),
    trackIds: z.array(z.string().regex(/^[0-9a-fA-F]{24}$/, 'Invalid id')).min(1),
    skippedCount: z.number().int().min(0).optional(),
  })
  .strict();

export function createBulkSyncJobHandler(deps: { storageDir: string }): JobHandler {
  const { storageDir } = deps;

  return async ({ jobId, payload, signal, report }): Promise<JobHandlerResult> => {
    const parsed = bulkSyncPayloadSchema.safeParse(payload);
    if (!parsed.success) {
      throw new AppError(400, 'INVALID_JOB_PAYLOAD', 'Invalid bulk sync job payload');
    }
    const { action, trackIds } = parsed.data;
    const skipped = parsed.data.skippedCount ?? 0;
    const total = trackIds.length;
    const entries: Array<Record<string, unknown>> = [];
    let succeeded = 0;
    let failed = 0;

    await report('processing', 0, `Processing ${total} track${total === 1 ? '' : 's'}`);

    for (let index = 0; index < total; index += 1) {
      throwIfAborted(signal);
      const trackId = trackIds[index]!;
      try {
        const track = await performTrackStorageAction(
          storageDir,
          action,
          trackId,
          jobId,
          signal,
        );
        succeeded += 1;
        entries.push({
          trackId,
          status: 'succeeded',
          storageState: track.storageState,
        });
      } catch (error) {
        if (signal?.aborted || isAbortError(error)) throw error;
        await reconcileTrackRecord(storageDir, trackId).catch(() => undefined);
        failed += 1;
        const message =
          error instanceof AppError
            ? error.message
            : error instanceof Error
              ? error.message
              : 'Storage operation failed';
        entries.push({
          trackId,
          status: 'failed',
          error: {
            code: error instanceof AppError ? error.code : 'STORAGE_ACTION_FAILED',
            message,
          },
        });
      }

      const progress = Math.round(((index + 1) / total) * 100);
      await report(
        'processing',
        progress,
        `Processed ${index + 1} of ${total} (${succeeded} succeeded, ${failed} failed)`,
      );
    }

    throwIfAborted(signal);
    return {
      result: {
        action,
        total,
        succeeded,
        failed,
        skipped,
        entries,
      },
    };
  };
}
