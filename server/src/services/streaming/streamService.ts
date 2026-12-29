import type { Stats } from 'node:fs';
import path from 'node:path';
import type { Types } from 'mongoose';
import { AppError } from '../../errors/AppError.js';
import { TrackModel, type TrackDoc } from '../../models/Track.js';
import { getGridFSFileInfo } from '../storage/gridfs.js';
import { resolveInsideDirectory, statRegularFile } from '../storage/localFiles.js';

export interface LocalTrackFileResource {
  source: 'local';
  track: TrackDoc;
  filePath: string;
  size: number;
  stat: Stats;
  contentType: string;
}

export interface GridFSTrackFileResource {
  source: 'gridfs';
  track: TrackDoc;
  fileId: Types.ObjectId;
  size: number;
  uploadDate: Date;
  contentType: string;
}

export type TrackFileResource = LocalTrackFileResource | GridFSTrackFileResource;

const AUDIO_CONTENT_TYPES: Record<string, string> = {
  mp3: 'audio/mpeg',
  opus: 'audio/ogg',
  ogg: 'audio/ogg',
  oga: 'audio/ogg',
  m4a: 'audio/mp4',
  mp4: 'audio/mp4',
  aac: 'audio/aac',
  webm: 'audio/webm',
  flac: 'audio/flac',
  wav: 'audio/wav',
};

const COVER_CONTENT_TYPES: Record<string, string> = {
  webp: 'image/webp',
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
};

function extensionOf(fileName: string): string {
  return path.extname(fileName).slice(1).toLowerCase();
}

export function audioContentType(track: Pick<TrackDoc, 'format' | 'localFile'>): string {
  const format = track.format.trim().toLowerCase();
  const byFormat = AUDIO_CONTENT_TYPES[format];
  if (byFormat) return byFormat;
  const extension = track.localFile ? extensionOf(track.localFile) : '';
  return AUDIO_CONTENT_TYPES[extension] ?? 'application/octet-stream';
}

export function coverContentType(
  track: Pick<TrackDoc, 'coverMime' | 'localCoverFile'>,
  fallbackFileName?: string,
): string {
  const declared = track.coverMime?.split(';')[0]?.trim().toLowerCase();
  if (declared) {
    const isAllowed = Object.values(COVER_CONTENT_TYPES).includes(declared);
    if (isAllowed) return declared;
  }
  const extension = track.localCoverFile
    ? extensionOf(track.localCoverFile)
    : fallbackFileName
      ? extensionOf(fallbackFileName)
      : '';
  return COVER_CONTENT_TYPES[extension] ?? 'application/octet-stream';
}

async function findTrack(trackId: string): Promise<TrackDoc> {
  const track = await TrackModel.findById(trackId).exec();
  if (!track) throw new AppError(404, 'TRACK_NOT_FOUND', 'Track not found');
  return track;
}

export async function getTrackAudioResource(
  storageDir: string,
  trackId: string,
): Promise<TrackFileResource> {
  const track = await findTrack(trackId);
  if (track.localFile) {
    const filePath = resolveInsideDirectory(
      path.join(storageDir, 'tracks'),
      track.localFile,
    );
    const stat = filePath ? await statRegularFile(filePath) : null;
    if (filePath && stat) {
      return {
        source: 'local',
        track,
        filePath,
        size: stat.size,
        stat,
        contentType: audioContentType(track),
      };
    }
  }

  if (track.gridfsAudioId) {
    const info = await getGridFSFileInfo('audio', track.gridfsAudioId).catch(() => null);
    if (info) {
      return {
        source: 'gridfs',
        track,
        fileId: track.gridfsAudioId,
        size: info.length,
        uploadDate: info.uploadDate,
        contentType: audioContentType(track),
      };
    }
  }

  throw new AppError(404, 'TRACK_AUDIO_NOT_FOUND', 'Audio file not found');
}

export async function getTrackCoverResource(
  storageDir: string,
  trackId: string,
): Promise<TrackFileResource> {
  const track = await findTrack(trackId);
  if (track.localCoverFile) {
    const filePath = resolveInsideDirectory(
      path.join(storageDir, 'covers'),
      track.localCoverFile,
    );
    const stat = filePath ? await statRegularFile(filePath) : null;
    if (filePath && stat) {
      return {
        source: 'local',
        track,
        filePath,
        size: stat.size,
        stat,
        contentType: coverContentType(track),
      };
    }
  }

  if (track.gridfsCoverId) {
    const info = await getGridFSFileInfo('cover', track.gridfsCoverId).catch(() => null);
    if (info) {
      return {
        source: 'gridfs',
        track,
        fileId: track.gridfsCoverId,
        size: info.length,
        uploadDate: info.uploadDate,
        contentType: coverContentType(track, info.filename),
      };
    }
  }

  throw new AppError(404, 'TRACK_COVER_NOT_FOUND', 'Cover image not found');
}

export function fileEtag(stat: Pick<Stats, 'size' | 'mtimeMs'>): string {
  return `"${stat.size.toString(16)}-${Math.trunc(stat.mtimeMs).toString(16)}"`;
}

export function resourceEtag(resource: TrackFileResource): string {
  if (resource.source === 'local') return fileEtag(resource.stat);
  return `"${resource.size.toString(16)}-${Math.trunc(resource.uploadDate.getTime()).toString(16)}"`;
}

export function resourceLastModified(resource: TrackFileResource): Date {
  return resource.source === 'local' ? resource.stat.mtime : resource.uploadDate;
}

export function ifNoneMatchSatisfied(
  ifNoneMatch: string | undefined,
  etag: string,
): boolean {
  if (!ifNoneMatch) return false;
  const normalize = (value: string): string => value.trim().replace(/^W\//, '');
  const target = normalize(etag);
  return ifNoneMatch
    .split(',')
    .map((entry) => normalize(entry))
    .some((entry) => entry === '*' || entry === target);
}
