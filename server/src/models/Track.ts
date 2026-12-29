import mongoose, { type Model, type Types } from 'mongoose';

export const TRACK_STORAGE_STATES = ['local_only', 'db_only', 'synced'] as const;
export type TrackStorageState = (typeof TRACK_STORAGE_STATES)[number];

export interface TrackDoc {
  _id: Types.ObjectId;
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
  localFile: string | null;
  gridfsAudioId: Types.ObjectId | null;
  localCoverFile: string | null;
  gridfsCoverId: Types.ObjectId | null;
  coverMime: string | null;
  storageState: TrackStorageState;
  categoryIds: Types.ObjectId[];
  createdAt: Date;
  updatedAt: Date;
}

const trackSchema = new mongoose.Schema<TrackDoc>(
  {
    title: { type: String, required: true, trim: true, maxlength: 300 },
    artist: { type: String, default: '', trim: true, maxlength: 300 },
    album: { type: String, default: '', trim: true, maxlength: 300 },
    durationSec: { type: Number, required: true, min: 0 },
    format: { type: String, required: true, trim: true, maxlength: 20 },
    bitrateKbps: { type: Number, default: null, min: 0 },
    sizeBytes: { type: Number, required: true, min: 0 },
    sha256: { type: String, required: true, trim: true },
    sourceUrl: { type: String, required: true, trim: true },
    sourceId: { type: String, required: true, trim: true },
    preset: { type: String, required: true, trim: true },
    localFile: { type: String, default: null },
    gridfsAudioId: { type: mongoose.Schema.Types.ObjectId, default: null },
    localCoverFile: { type: String, default: null },
    gridfsCoverId: { type: mongoose.Schema.Types.ObjectId, default: null },
    coverMime: { type: String, default: null },
    storageState: {
      type: String,
      enum: TRACK_STORAGE_STATES,
      required: true,
      default: 'local_only',
    },
    categoryIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Category' }],
  },
  { timestamps: true, collection: 'tracks' },
);

// Pagination (descending cursor; ascending scans the same index in reverse).
trackSchema.index({ createdAt: -1, _id: -1 });
trackSchema.index({ storageState: 1 });
trackSchema.index({ categoryIds: 1 });
trackSchema.index({ sourceId: 1 });
trackSchema.index({ sha256: 1 });

export const TrackModel: Model<TrackDoc> =
  (mongoose.models.Track as Model<TrackDoc> | undefined) ??
  mongoose.model<TrackDoc>('Track', trackSchema);
