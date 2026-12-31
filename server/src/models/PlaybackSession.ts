import mongoose, { type Model, type Types } from 'mongoose';

export type PlaybackQueueKind = 'tracks' | 'playlist';
export type PlaybackRepeatMode = 'off' | 'all' | 'one';

export interface PlaybackTrackSnapshot {
  id: string;
  title: string;
  artist: string;
  album?: string;
  coverUrl?: string;
  durationSec?: number;
  lyrics?: string;
}

export interface PlaybackSessionDoc {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  track: PlaybackTrackSnapshot;
  queue: PlaybackTrackSnapshot[];
  queueKind: PlaybackQueueKind;
  currentTime: number;
  duration: number;
  volume: number;
  muted: boolean;
  repeat: PlaybackRepeatMode;
  shuffle: boolean;
  createdAt: Date;
  updatedAt: Date;
}

const playbackTrackSchema = new mongoose.Schema<PlaybackTrackSnapshot>(
  {
    id: { type: String, required: true, trim: true, maxlength: 128 },
    title: { type: String, required: true, trim: true, maxlength: 300 },
    artist: { type: String, default: '', trim: true, maxlength: 300 },
    album: { type: String, trim: true, maxlength: 300 },
    coverUrl: { type: String, trim: true, maxlength: 2048 },
    durationSec: { type: Number, min: 0 },
    lyrics: { type: String, maxlength: 50_000 },
  },
  { _id: false },
);

const playbackSessionSchema = new mongoose.Schema<PlaybackSessionDoc>(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, unique: true },
    track: { type: playbackTrackSchema, required: true },
    queue: { type: [playbackTrackSchema], default: [] },
    queueKind: { type: String, enum: ['tracks', 'playlist'], default: 'tracks' },
    currentTime: { type: Number, default: 0, min: 0 },
    duration: { type: Number, default: 0, min: 0 },
    volume: { type: Number, default: 0.8, min: 0, max: 1 },
    muted: { type: Boolean, default: false },
    repeat: { type: String, enum: ['off', 'all', 'one'], default: 'off' },
    shuffle: { type: Boolean, default: false },
  },
  { timestamps: true, collection: 'playback_sessions' },
);

playbackSessionSchema.index({ updatedAt: -1 });

export const PlaybackSessionModel: Model<PlaybackSessionDoc> =
  (mongoose.models.PlaybackSession as Model<PlaybackSessionDoc> | undefined) ??
  mongoose.model<PlaybackSessionDoc>('PlaybackSession', playbackSessionSchema);
