import fs from 'node:fs/promises';
import path from 'node:path';
import { Types } from 'mongoose';
import { z } from 'zod';
import { AppError } from '../../errors/AppError.js';
import { TrackModel } from '../../models/Track.js';
import type { JobHandler, JobHandlerResult } from '../jobs/jobQueue.js';
import { isAbortError, throwIfAborted } from '../media/process.js';
import { ensureStorageDirs } from '../../utils/filesystem.js';
import { deleteGridFSFile, getGridFSBucket, type GridFSKind } from './gridfs.js';
import { resolveInsideDirectory } from './localFiles.js';

export type ReconcileFileKind = 'audio' | 'cover';

const LOCAL_DIR_BY_KIND: Record<ReconcileFileKind, string> = {
  audio: 'tracks',
  cover: 'covers',
};

export interface OrphanLocalFile {
  kind: ReconcileFileKind;
  file: string;
  sizeBytes: number;
}

export interface OrphanGridFSFile {
  kind: ReconcileFileKind;
  id: string;
  filename: string;
  sizeBytes: number;
}

export interface MissingLocalFile {
  kind: ReconcileFileKind;
  trackId: string;
  file: string;
}

export interface MissingGridFSFile {
  kind: ReconcileFileKind;
  trackId: string;
  id: string;
}

export interface ReconcileReport {
  scannedAt: string;
  trackCount: number;
  scanned: {
    localAudioFiles: number;
    localCoverFiles: number;
    gridfsAudioFiles: number;
    gridfsCoverFiles: number;
  };
  orphans: {
    local: OrphanLocalFile[];
    gridfs: OrphanGridFSFile[];
  };
  missing: {
    local: MissingLocalFile[];
    gridfs: MissingGridFSFile[];
  };
  summary: {
    orphanLocal: number;
    orphanGridfs: number;
    missingLocal: number;
    missingGridfs: number;
  };
}

export interface QuarantinedLocalFile extends OrphanLocalFile {
  quarantineFile: string;
}

export interface ReconcileActions {
  quarantinedLocal: QuarantinedLocalFile[];
  deletedGridfs: Array<{ kind: ReconcileFileKind; id: string }>;
  errors: Array<{ kind: string; target: string; message: string }>;
}

export interface ReconcileJobResult {
  apply: boolean;
  report: ReconcileReport;
  actions: ReconcileActions;
}

async function listLocalFiles(dir: string): Promise<string[]> {
  try {
    const entries = await fs.readdir(dir, { withFileTypes: true });
    return entries
      .filter((entry) => entry.isFile())
      .map((entry) => entry.name)
      .sort();
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw error;
  }
}

async function localFileSize(filePath: string): Promise<number> {
  try {
    const stat = await fs.stat(filePath);
    return stat.isFile() ? stat.size : 0;
  } catch {
    return 0;
  }
}

interface GridFileSummary {
  id: string;
  filename: string;
  sizeBytes: number;
}

async function listGridFSFiles(kind: GridFSKind): Promise<GridFileSummary[]> {
  const files = await getGridFSBucket(kind).find({}).toArray();
  return files
    .map((file) => ({
      id: file._id.toString(),
      filename: file.filename ?? '',
      sizeBytes: file.length ?? 0,
    }))
    .sort((a, b) => a.id.localeCompare(b.id));
}

function compareMissing(
  a: MissingLocalFile | MissingGridFSFile,
  b: MissingLocalFile | MissingGridFSFile,
): number {
  return (
    a.trackId.localeCompare(b.trackId) ||
    a.kind.localeCompare(b.kind) ||
    ('file' in a ? a.file : a.id).localeCompare('file' in b ? b.file : b.id)
  );
}

export async function buildReconcileReport(
  storageDir: string,
  signal?: AbortSignal,
): Promise<ReconcileReport> {
  throwIfAborted(signal);
  const tracksDir = path.join(storageDir, 'tracks');
  const coversDir = path.join(storageDir, 'covers');
  const [audioFiles, coverFiles, trackDocs, gridfsAudio, gridfsCover] = await Promise.all([
    listLocalFiles(tracksDir),
    listLocalFiles(coversDir),
    TrackModel.find()
      .select({
        _id: 1,
        localFile: 1,
        localCoverFile: 1,
        gridfsAudioId: 1,
        gridfsCoverId: 1,
      })
      .lean()
      .exec(),
    listGridFSFiles('audio'),
    listGridFSFiles('cover'),
  ]);
  throwIfAborted(signal);

  const referencedLocalAudio = new Set<string>();
  const referencedLocalCover = new Set<string>();
  const referencedGridfsAudio = new Set<string>();
  const referencedGridfsCover = new Set<string>();

  for (const track of trackDocs) {
    if (track.localFile) referencedLocalAudio.add(track.localFile);
    if (track.localCoverFile) referencedLocalCover.add(track.localCoverFile);
    if (track.gridfsAudioId) referencedGridfsAudio.add(track.gridfsAudioId.toString());
    if (track.gridfsCoverId) referencedGridfsCover.add(track.gridfsCoverId.toString());
  }

  const localAudioSet = new Set(audioFiles);
  const localCoverSet = new Set(coverFiles);
  const gridfsAudioMap = new Map(gridfsAudio.map((file) => [file.id, file]));
  const gridfsCoverMap = new Map(gridfsCover.map((file) => [file.id, file]));

  const orphanLocal: OrphanLocalFile[] = [];
  for (const file of audioFiles) {
    if (!referencedLocalAudio.has(file)) {
      orphanLocal.push({
        kind: 'audio',
        file,
        sizeBytes: await localFileSize(path.join(tracksDir, file)),
      });
    }
  }
  for (const file of coverFiles) {
    if (!referencedLocalCover.has(file)) {
      orphanLocal.push({
        kind: 'cover',
        file,
        sizeBytes: await localFileSize(path.join(coversDir, file)),
      });
    }
  }
  orphanLocal.sort(
    (a, b) => a.kind.localeCompare(b.kind) || a.file.localeCompare(b.file),
  );

  const orphanGridfs: OrphanGridFSFile[] = [];
  for (const file of gridfsAudio) {
    if (!referencedGridfsAudio.has(file.id)) {
      orphanGridfs.push({ kind: 'audio', ...file });
    }
  }
  for (const file of gridfsCover) {
    if (!referencedGridfsCover.has(file.id)) {
      orphanGridfs.push({ kind: 'cover', ...file });
    }
  }
  orphanGridfs.sort(
    (a, b) => a.kind.localeCompare(b.kind) || a.id.localeCompare(b.id),
  );

  const missingLocal: MissingLocalFile[] = [];
  const missingGridfs: MissingGridFSFile[] = [];
  for (const track of trackDocs) {
    const trackId = track._id.toString();
    if (track.localFile && !localAudioSet.has(track.localFile)) {
      missingLocal.push({ kind: 'audio', trackId, file: track.localFile });
    }
    if (track.localCoverFile && !localCoverSet.has(track.localCoverFile)) {
      missingLocal.push({ kind: 'cover', trackId, file: track.localCoverFile });
    }
    if (track.gridfsAudioId) {
      const id = track.gridfsAudioId.toString();
      if (!gridfsAudioMap.has(id)) {
        missingGridfs.push({ kind: 'audio', trackId, id });
      }
    }
    if (track.gridfsCoverId) {
      const id = track.gridfsCoverId.toString();
      if (!gridfsCoverMap.has(id)) {
        missingGridfs.push({ kind: 'cover', trackId, id });
      }
    }
  }
  missingLocal.sort(compareMissing);
  missingGridfs.sort(compareMissing);

  return {
    scannedAt: new Date().toISOString(),
    trackCount: trackDocs.length,
    scanned: {
      localAudioFiles: audioFiles.length,
      localCoverFiles: coverFiles.length,
      gridfsAudioFiles: gridfsAudio.length,
      gridfsCoverFiles: gridfsCover.length,
    },
    orphans: { local: orphanLocal, gridfs: orphanGridfs },
    missing: { local: missingLocal, gridfs: missingGridfs },
    summary: {
      orphanLocal: orphanLocal.length,
      orphanGridfs: orphanGridfs.length,
      missingLocal: missingLocal.length,
      missingGridfs: missingGridfs.length,
    },
  };
}

async function quarantineLocalOrphan(
  storageDir: string,
  kind: ReconcileFileKind,
  file: string,
  jobId: string,
): Promise<string> {
  const dirName = LOCAL_DIR_BY_KIND[kind];
  const sourcePath = resolveInsideDirectory(path.join(storageDir, dirName), file);
  if (!sourcePath) {
    throw new Error('Refusing to quarantine a file outside its storage directory');
  }
  const quarantineDir = path.join(storageDir, 'quarantine', dirName);
  await fs.mkdir(quarantineDir, { recursive: true });

  let destinationName = file;
  let destinationPath = path.join(quarantineDir, destinationName);
  try {
    await fs.access(destinationPath);
    const extension = path.extname(file);
    const base = path.basename(file, extension);
    destinationName = `${base}-${jobId}${extension}`;
    destinationPath = path.join(quarantineDir, destinationName);
  } catch {
    // Destination does not exist yet; keep the original file name.
  }

  await fs.rename(sourcePath, destinationPath);
  return path.relative(storageDir, destinationPath).split(path.sep).join('/');
}

const reconcilePayloadSchema = z
  .object({
    apply: z.boolean().optional(),
  })
  .strict();

export function createReconcileJobHandler(deps: { storageDir: string }): JobHandler {
  const { storageDir } = deps;

  return async ({ jobId, payload, signal, report }): Promise<JobHandlerResult> => {
    const parsed = reconcilePayloadSchema.safeParse(payload);
    if (!parsed.success) {
      throw new AppError(400, 'INVALID_JOB_PAYLOAD', 'Invalid reconcile job payload');
    }
    const apply = parsed.data.apply === true;

    await ensureStorageDirs(storageDir);
    await report('scanning', 0, 'Scanning local storage and GridFS');
    throwIfAborted(signal);

    const scan = await buildReconcileReport(storageDir, signal);
    const issueCount =
      scan.summary.orphanLocal +
      scan.summary.orphanGridfs +
      scan.summary.missingLocal +
      scan.summary.missingGridfs;
    await report(
      'scanning',
      100,
      issueCount === 0
        ? 'No storage issues found'
        : `Found ${issueCount} storage issue${issueCount === 1 ? '' : 's'}`,
    );

    const actions: ReconcileActions = {
      quarantinedLocal: [],
      deletedGridfs: [],
      errors: [],
    };

    if (apply) {
      const total = scan.orphans.local.length + scan.orphans.gridfs.length;
      let processed = 0;
      if (total > 0) {
        await report('applying', 0, 'Quarantining orphan files');
        for (const orphan of scan.orphans.local) {
          throwIfAborted(signal);
          try {
            const quarantineFile = await quarantineLocalOrphan(
              storageDir,
              orphan.kind,
              orphan.file,
              jobId,
            );
            actions.quarantinedLocal.push({ ...orphan, quarantineFile });
          } catch (error) {
            if (isAbortError(error)) throw error;
            actions.errors.push({
              kind: `local_${orphan.kind}`,
              target: orphan.file,
              message: error instanceof Error ? error.message : 'Quarantine failed',
            });
          }
          processed += 1;
          await report(
            'applying',
            Math.round((processed / total) * 100),
            `Cleaned up ${processed} of ${total} orphan file${total === 1 ? '' : 's'}`,
          );
        }

        for (const orphan of scan.orphans.gridfs) {
          throwIfAborted(signal);
          try {
            await deleteGridFSFile(orphan.kind, new Types.ObjectId(orphan.id));
            actions.deletedGridfs.push({ kind: orphan.kind, id: orphan.id });
          } catch (error) {
            if (isAbortError(error)) throw error;
            actions.errors.push({
              kind: `gridfs_${orphan.kind}`,
              target: orphan.id,
              message: error instanceof Error ? error.message : 'Delete failed',
            });
          }
          processed += 1;
          await report(
            'applying',
            Math.round((processed / total) * 100),
            `Cleaned up ${processed} of ${total} orphan file${total === 1 ? '' : 's'}`,
          );
        }
      }
    }

    const result: ReconcileJobResult = { apply, report: scan, actions };
    return { result: { ...result } };
  };
}
