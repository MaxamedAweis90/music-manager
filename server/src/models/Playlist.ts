import mongoose, { type Model, type Types } from 'mongoose';

export interface PlaylistDoc {
  _id: Types.ObjectId;
  name: string;
  description: string;
  trackIds: Types.ObjectId[];
  createdAt: Date;
  updatedAt: Date;
}

const playlistSchema = new mongoose.Schema<PlaylistDoc>(
  {
    name: { type: String, required: true, trim: true, maxlength: 160 },
    description: { type: String, default: '', trim: true, maxlength: 1000 },
    trackIds: [{ type: mongoose.Schema.Types.ObjectId, ref: 'Track' }],
  },
  { timestamps: true, collection: 'playlists' },
);

playlistSchema.index({ updatedAt: -1, _id: -1 });
playlistSchema.index({ trackIds: 1 });

export const PlaylistModel: Model<PlaylistDoc> =
  (mongoose.models.Playlist as Model<PlaylistDoc> | undefined) ??
  mongoose.model<PlaylistDoc>('Playlist', playlistSchema);
