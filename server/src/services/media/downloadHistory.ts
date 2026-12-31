import { DownloadHistoryModel } from '../../models/DownloadHistory.js';
import { TrackModel } from '../../models/Track.js';

export const DOWNLOAD_STATES = [
  'not_downloaded',
  'downloaded',
  'previously_downloaded',
] as const;
export type DownloadState = (typeof DOWNLOAD_STATES)[number];

export interface SourceDownloadState {
  downloadState: DownloadState;
  trackId: string | null;
}

/**
 * Resolves each source id against the live library first, then download
 * history. A source with a track is `downloaded`; a source that only has
 * history (deleted track) is `previously_downloaded`.
 */
export async function resolveDownloadStates(
  sourceIds: string[],
): Promise<Map<string, SourceDownloadState>> {
  const unique = [...new Set(sourceIds)];
  const states = new Map<string, SourceDownloadState>();
  if (unique.length === 0) return states;

  const [tracks, history] = await Promise.all([
    TrackModel.find({ sourceId: { $in: unique } })
      .sort({ createdAt: 1 })
      .select({ _id: 1, sourceId: 1 })
      .lean()
      .exec(),
    DownloadHistoryModel.find({ sourceId: { $in: unique } })
      .select({ sourceId: 1 })
      .lean()
      .exec(),
  ]);

  const trackBySource = new Map<string, string>();
  for (const track of tracks) {
    if (!trackBySource.has(track.sourceId)) {
      trackBySource.set(track.sourceId, track._id.toString());
    }
  }
  const historySources = new Set(history.map((entry) => entry.sourceId));

  for (const sourceId of unique) {
    const trackId = trackBySource.get(sourceId);
    if (trackId) {
      states.set(sourceId, { downloadState: 'downloaded', trackId });
    } else if (historySources.has(sourceId)) {
      states.set(sourceId, { downloadState: 'previously_downloaded', trackId: null });
    } else {
      states.set(sourceId, { downloadState: 'not_downloaded', trackId: null });
    }
  }
  return states;
}

export async function recordDownload(sourceId: string, title: string): Promise<void> {
  const now = new Date();
  await DownloadHistoryModel.updateOne(
    { sourceId },
    {
      $set: { title, lastDownloadedAt: now },
      $setOnInsert: { firstDownloadedAt: now },
    },
    { upsert: true },
  ).exec();
}

/**
 * Ensures deleting a track always leaves a history marker, including for
 * library rows created before download history existed.
 */
export async function recordDeletedTrack(track: {
  sourceId: string;
  title: string;
  createdAt?: Date;
}): Promise<void> {
  const when = track.createdAt ?? new Date();
  await DownloadHistoryModel.updateOne(
    { sourceId: track.sourceId },
    {
      $set: { title: track.title },
      $setOnInsert: { firstDownloadedAt: when, lastDownloadedAt: when },
    },
    { upsert: true },
  ).exec();
}
