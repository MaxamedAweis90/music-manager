import fs from 'node:fs/promises';
import type { Stats } from 'node:fs';
import path from 'node:path';
import { AppError } from '../../errors/AppError.js';
import { TrackModel, type TrackDoc } from '../../models/Track.js';

export interface TrackFileResource {
  track: TrackDoc;
  filePath: string;
  size: number;
  stat: Stats;
  contentType: string;
}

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
): string {
  const declared = track.coverMime?.split(';')[0]?.trim().toLowerCase();
  if (declared) {
    const isAllowed = Object.values(COVER_CONTENT_TYPES).includes(declared);
    if (isAllowed) return declared;
  }
  const extension = track.localCoverFile ? extensionOf(track.localCoverFile) : '';
  return COVER_CONTENT_TYPES[extension] ?? 'application/octet-stream';
}

function resolveInsideDirectory(baseDir: string, fileName: string): string | null {
  if (!fileName || fileName.includes('\0') || path.isAbsolute(fileName)) return null;
  const base = path.resolve(baseDir);
  const resolved = path.resolve(base, fileName);
  if (resolved === base || !resolved.startsWith(`${base}${path.sep}`)) return null;
  return resolved;
}

async function statRegularFile(filePath: string): Promise<Stats | null> {
  try {
    const stat = await fs.stat(filePath);
    return stat.isFile() ? stat : null;
  } catch {
    return null;
  }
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
  if (!track.localFile) {
    throw new AppError(404, 'TRACK_AUDIO_NOT_FOUND', 'Audio file not found');
  }

  const filePath = resolveInsideDirectory(
    path.join(storageDir, 'tracks'),
    track.localFile,
  );
  const stat = filePath ? await statRegularFile(filePath) : null;
  if (!filePath || !stat) {
    throw new AppError(404, 'TRACK_AUDIO_NOT_FOUND', 'Audio file not found');
  }

  return {
    track,
    filePath,
    size: stat.size,
    stat,
    contentType: audioContentType(track),
  };
}

export async function getTrackCoverResource(
  storageDir: string,
  trackId: string,
): Promise<TrackFileResource> {
  const track = await findTrack(trackId);
  if (!track.localCoverFile) {
    throw new AppError(404, 'TRACK_COVER_NOT_FOUND', 'Cover image not found');
  }

  const filePath = resolveInsideDirectory(
    path.join(storageDir, 'covers'),
    track.localCoverFile,
  );
  const stat = filePath ? await statRegularFile(filePath) : null;
  if (!filePath || !stat) {
    throw new AppError(404, 'TRACK_COVER_NOT_FOUND', 'Cover image not found');
  }

  return {
    track,
    filePath,
    size: stat.size,
    stat,
    contentType: coverContentType(track),
  };
}

export function fileEtag(stat: Pick<Stats, 'size' | 'mtimeMs'>): string {
  return `"${stat.size.toString(16)}-${Math.trunc(stat.mtimeMs).toString(16)}"`;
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
