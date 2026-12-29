import { Types } from 'mongoose';
import { TrackModel, type TrackDoc } from '../../src/models/Track.js';

export type TrackFixtureOverrides = Partial<TrackDoc>;

/**
 * Builds a complete track document. Tests insert it straight into the test
 * database so timestamps and storage fields stay exactly as specified.
 */
export function buildTrackFixture(overrides: TrackFixtureOverrides = {}): TrackDoc {
  const createdAt = overrides.createdAt ?? new Date('2026-01-01T00:00:00.000Z');
  return {
    _id: overrides._id ?? new Types.ObjectId(),
    title: 'Test Track',
    artist: 'Test Artist',
    album: '',
    durationSec: 180,
    format: 'mp3',
    bitrateKbps: 128,
    sizeBytes: 1024,
    sha256: 'a'.repeat(64),
    sourceUrl: 'https://www.youtube.com/watch?v=dQw4w9WgXcQ',
    sourceId: 'dQw4w9WgXcQ',
    preset: 'mp3_128',
    localFile: 'test-track.mp3',
    gridfsAudioId: null,
    localCoverFile: null,
    gridfsCoverId: null,
    coverMime: null,
    storageState: 'local_only',
    categoryIds: [],
    ...overrides,
    createdAt,
    updatedAt: overrides.updatedAt ?? createdAt,
  };
}

export async function createTrackFixture(
  overrides: TrackFixtureOverrides = {},
): Promise<TrackDoc> {
  const track = buildTrackFixture(overrides);
  await TrackModel.collection.insertOne(track);
  return track;
}
