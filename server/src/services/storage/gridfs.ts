import crypto from 'node:crypto';
import { createReadStream, createWriteStream } from 'node:fs';
import fs from 'node:fs/promises';
import path from 'node:path';
import { pipeline } from 'node:stream/promises';
import mongoose, { type Types } from 'mongoose';
import { AppError } from '../../errors/AppError.js';
import { throwIfAborted } from '../media/process.js';
import type { FileHashResult } from './localFiles.js';

export const GRIDFS_KINDS = ['audio', 'cover'] as const;
export type GridFSKind = (typeof GRIDFS_KINDS)[number];

const BUCKET_NAMES: Record<GridFSKind, string> = {
  audio: 'audio',
  cover: 'covers',
};

export interface GridFSMetadata {
  trackId: string;
  sha256: string;
  size: number;
  kind: GridFSKind;
}

export function getGridFSBucket(kind: GridFSKind): mongoose.mongo.GridFSBucket {
  const db = mongoose.connection.db;
  if (!db) {
    throw new AppError(503, 'DATABASE_UNAVAILABLE', 'Database connection is not ready');
  }
  return new mongoose.mongo.GridFSBucket(db, { bucketName: BUCKET_NAMES[kind] });
}

export async function uploadFileToGridFS(
  kind: GridFSKind,
  filePath: string,
  options: { filename: string; metadata: GridFSMetadata },
): Promise<Types.ObjectId> {
  const bucket = getGridFSBucket(kind);
  const upload = bucket.openUploadStream(options.filename, {
    metadata: options.metadata,
  });
  try {
    await pipeline(createReadStream(filePath), upload);
    if (!upload.id) {
      throw new Error('GridFS upload did not produce a file id');
    }
    return upload.id;
  } catch (error) {
    try {
      await upload.abort();
    } catch {
      // The stream may already have failed and cleaned itself up.
    }
    throw error;
  }
}

export async function getGridFSFileInfo(
  kind: GridFSKind,
  id: Types.ObjectId,
): Promise<mongoose.mongo.GridFSFile | null> {
  const bucket = getGridFSBucket(kind);
  return bucket.find({ _id: id }).next();
}

export async function downloadGridFSToFile(
  kind: GridFSKind,
  id: Types.ObjectId,
  destinationPath: string,
  signal?: AbortSignal,
): Promise<void> {
  throwIfAborted(signal);
  await fs.mkdir(path.dirname(destinationPath), { recursive: true });
  const stream = getGridFSBucket(kind).openDownloadStream(id);
  const onAbort = (): void => {
    if (!stream.destroyed) stream.destroy(new Error('Operation aborted'));
  };
  signal?.addEventListener('abort', onAbort, { once: true });
  try {
    await pipeline(stream, createWriteStream(destinationPath));
  } catch (error) {
    if (!stream.destroyed) stream.destroy();
    throw error;
  } finally {
    signal?.removeEventListener('abort', onAbort);
  }
}

export async function hashGridFSFile(
  kind: GridFSKind,
  id: Types.ObjectId,
  signal?: AbortSignal,
): Promise<FileHashResult> {
  throwIfAborted(signal);
  const stream = getGridFSBucket(kind).openDownloadStream(id);
  const hash = crypto.createHash('sha256');
  let sizeBytes = 0;
  try {
    for await (const chunk of stream) {
      throwIfAborted(signal);
      const buffer = chunk as Buffer;
      sizeBytes += buffer.length;
      hash.update(buffer);
    }
  } catch (error) {
    if (!stream.destroyed) stream.destroy();
    throw error;
  }
  return { sha256: hash.digest('hex'), sizeBytes };
}

/**
 * Deletes a GridFS file idempotently. Returns true when a file was removed and
 * false when it was already absent.
 */
export async function deleteGridFSFile(
  kind: GridFSKind,
  id: Types.ObjectId,
): Promise<boolean> {
  const bucket = getGridFSBucket(kind);
  try {
    await bucket.delete(id);
    return true;
  } catch (error) {
    if (error instanceof Error && /file not found/i.test(error.message)) {
      return false;
    }
    throw error;
  }
}

export function parseGridFSMetadata(
  metadata: unknown,
): Partial<GridFSMetadata> | null {
  if (!metadata || typeof metadata !== 'object') return null;
  const raw = metadata as Record<string, unknown>;
  const parsed: Partial<GridFSMetadata> = {};
  if (typeof raw.trackId === 'string') parsed.trackId = raw.trackId;
  if (typeof raw.sha256 === 'string') parsed.sha256 = raw.sha256;
  if (typeof raw.size === 'number') parsed.size = raw.size;
  if (raw.kind === 'audio' || raw.kind === 'cover') parsed.kind = raw.kind;
  return parsed;
}

export function openGridFSDownloadStream(
  kind: GridFSKind,
  id: Types.ObjectId,
  range?: { start: number; endExclusive: number },
): ReturnType<mongoose.mongo.GridFSBucket['openDownloadStream']> {
  const bucket = getGridFSBucket(kind);
  if (!range) return bucket.openDownloadStream(id);
  return bucket.openDownloadStream(id, {
    start: range.start,
    end: range.endExclusive,
  });
}
