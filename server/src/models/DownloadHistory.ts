import mongoose, { type Model, type Types } from 'mongoose';

/**
 * Remembers that a source was downloaded at least once. Tracks live in the
 * library while a `DownloadHistory` row outlives deletion so search results
 * can distinguish "previously downloaded" from "never downloaded".
 */
export interface DownloadHistoryDoc {
  _id: Types.ObjectId;
  sourceId: string;
  title: string;
  firstDownloadedAt: Date;
  lastDownloadedAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const downloadHistorySchema = new mongoose.Schema<DownloadHistoryDoc>(
  {
    sourceId: { type: String, required: true, trim: true },
    title: { type: String, default: '', trim: true, maxlength: 300 },
    firstDownloadedAt: { type: Date, required: true },
    lastDownloadedAt: { type: Date, required: true },
  },
  { timestamps: true, collection: 'download_history' },
);

downloadHistorySchema.index({ sourceId: 1 }, { unique: true });

export const DownloadHistoryModel: Model<DownloadHistoryDoc> =
  (mongoose.models.DownloadHistory as Model<DownloadHistoryDoc> | undefined) ??
  mongoose.model<DownloadHistoryDoc>('DownloadHistory', downloadHistorySchema);
