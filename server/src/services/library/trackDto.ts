import type { TrackDoc, TrackStorageState } from '../../models/Track.js';

export interface TrackDTO {
  id: string;
  title: string;
  artist: string;
  album: string;
  durationSec: number;
  format: string;
  bitrateKbps: number | null;
  sizeBytes: number;
  sha256: string;
  sourceUrl: string;
  sourceId: string;
  preset: string;
  storageState: TrackStorageState;
  categoryIds: string[];
  hasCover: boolean;
  createdAt: string;
  updatedAt: string;
}

/**
 * Explicit public representation of a track. Internal storage locations
 * (`localFile`, `localCoverFile`) and GridFS ids stay server-side.
 */
export function toTrackDTO(track: TrackDoc): TrackDTO {
  return {
    id: track._id.toString(),
    title: track.title,
    artist: track.artist,
    album: track.album,
    durationSec: track.durationSec,
    format: track.format,
    bitrateKbps: track.bitrateKbps,
    sizeBytes: track.sizeBytes,
    sha256: track.sha256,
    sourceUrl: track.sourceUrl,
    sourceId: track.sourceId,
    preset: track.preset,
    storageState: track.storageState,
    categoryIds: track.categoryIds.map((id) => id.toString()),
    hasCover: Boolean(track.localCoverFile || track.gridfsCoverId),
    createdAt: track.createdAt.toISOString(),
    updatedAt: track.updatedAt.toISOString(),
  };
}
