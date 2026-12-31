import type { Types } from 'mongoose';
import {
  PlaybackSessionModel,
  type PlaybackQueueKind,
  type PlaybackRepeatMode,
  type PlaybackSessionDoc,
  type PlaybackTrackSnapshot,
} from '../../models/PlaybackSession.js';

export interface PlaybackSessionInput {
  track: PlaybackTrackSnapshot;
  queue: PlaybackTrackSnapshot[];
  queueKind: PlaybackQueueKind;
  currentTime: number;
  duration: number;
  volume: number;
  muted: boolean;
  repeat: PlaybackRepeatMode;
  shuffle: boolean;
}

export interface PlaybackSessionDTO {
  track: PlaybackTrackSnapshot;
  queue: PlaybackTrackSnapshot[];
  queueKind: PlaybackQueueKind;
  currentTime: number;
  duration: number;
  volume: number;
  muted: boolean;
  repeat: PlaybackRepeatMode;
  shuffle: boolean;
  updatedAt: string;
}

function normalizeTrack(track: PlaybackTrackSnapshot): PlaybackTrackSnapshot {
  return {
    id: track.id,
    title: track.title,
    artist: track.artist ?? '',
    ...(track.album ? { album: track.album } : {}),
    ...(track.coverUrl ? { coverUrl: track.coverUrl } : {}),
    ...(track.durationSec !== undefined ? { durationSec: track.durationSec } : {}),
    ...(track.lyrics ? { lyrics: track.lyrics } : {}),
  };
}

function dedupeQueue(queue: PlaybackTrackSnapshot[]): PlaybackTrackSnapshot[] {
  const seen = new Set<string>();
  const tracks: PlaybackTrackSnapshot[] = [];
  for (const entry of queue) {
    if (seen.has(entry.id)) continue;
    seen.add(entry.id);
    tracks.push(normalizeTrack(entry));
  }
  return tracks;
}

export function toPlaybackSessionDTO(doc: PlaybackSessionDoc): PlaybackSessionDTO {
  return {
    track: normalizeTrack(doc.track),
    queue: dedupeQueue(doc.queue),
    queueKind: doc.queueKind,
    currentTime: doc.currentTime,
    duration: doc.duration,
    volume: doc.volume,
    muted: doc.muted,
    repeat: doc.repeat,
    shuffle: doc.shuffle,
    updatedAt: doc.updatedAt.toISOString(),
  };
}

function normalizeSessionInput(input: PlaybackSessionInput): PlaybackSessionInput {
  const track = normalizeTrack(input.track);
  const rawQueue = dedupeQueue(input.queue);
  const queue = rawQueue.some((entry) => entry.id === track.id)
    ? rawQueue
    : [track, ...rawQueue];
  const playlist = input.queueKind === 'playlist';
  const repeat: PlaybackRepeatMode = playlist
    ? input.repeat
    : input.repeat === 'one'
      ? 'one'
      : 'off';
  return {
    track,
    queue,
    queueKind: input.queueKind,
    currentTime: input.currentTime,
    duration: input.duration,
    volume: input.volume,
    muted: input.muted,
    repeat,
    shuffle: playlist ? input.shuffle : false,
  };
}

export async function getPlaybackSession(
  userId: Types.ObjectId | string,
): Promise<PlaybackSessionDTO | null> {
  const doc = await PlaybackSessionModel.findOne({ userId }).lean().exec();
  if (!doc) return null;
  return toPlaybackSessionDTO(doc as PlaybackSessionDoc);
}

export async function savePlaybackSession(
  userId: Types.ObjectId | string,
  input: PlaybackSessionInput,
): Promise<PlaybackSessionDTO> {
  const normalized = normalizeSessionInput(input);
  const doc = await PlaybackSessionModel.findOneAndUpdate(
    { userId },
    {
      $set: {
        ...normalized,
      },
    },
    {
      upsert: true,
      returnDocument: 'after',
      setDefaultsOnInsert: true,
      runValidators: true,
    },
  )
    .lean()
    .exec();
  return toPlaybackSessionDTO(doc as PlaybackSessionDoc);
}

export async function clearPlaybackSession(
  userId: Types.ObjectId | string,
): Promise<void> {
  await PlaybackSessionModel.deleteOne({ userId }).exec();
}
