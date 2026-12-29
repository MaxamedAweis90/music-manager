import mongoose, { type Model, type Types } from 'mongoose';

export interface DeviceDoc {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  name: string;
  userAgent: string;
  lastIp: string;
  tokenHash: string;
  saved: boolean;
  isMain: boolean;
  createdAt: Date;
  lastSeenAt: Date;
  expiresAt: Date;
  revokedAt: Date | null;
}

const deviceSchema = new mongoose.Schema<DeviceDoc>(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    name: { type: String, required: true, trim: true, maxlength: 80 },
    userAgent: { type: String, default: '' },
    lastIp: { type: String, default: '' },
    tokenHash: { type: String, required: true, unique: true },
    saved: { type: Boolean, default: true },
    isMain: { type: Boolean, default: false },
    createdAt: { type: Date, required: true, default: Date.now },
    lastSeenAt: { type: Date, required: true, default: Date.now },
    expiresAt: { type: Date, required: true },
    revokedAt: { type: Date, default: null },
  },
  { collection: 'devices' },
);

deviceSchema.index({ userId: 1, revokedAt: 1, expiresAt: 1 });
deviceSchema.index({ userId: 1, isMain: 1 });

export const DeviceModel: Model<DeviceDoc> =
  (mongoose.models.Device as Model<DeviceDoc> | undefined) ?? mongoose.model<DeviceDoc>('Device', deviceSchema);
