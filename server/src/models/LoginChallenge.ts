import mongoose, { type Model, type Types } from 'mongoose';

export interface LoginChallengeDoc {
  _id: Types.ObjectId;
  userId: Types.ObjectId;
  purpose: 'login' | 'password_reset';
  deviceLabel: string;
  userAgent: string;
  ip: string;
  codeHash: string;
  expiresAt: Date;
  lastSentAt: Date;
  attempts: number;
  consumedAt: Date | null;
  createdAt: Date;
}

const loginChallengeSchema = new mongoose.Schema<LoginChallengeDoc>(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: 'User', required: true, index: true },
    purpose: {
      type: String,
      enum: ['login', 'password_reset'],
      required: true,
      default: 'login',
    },
    deviceLabel: { type: String, required: true },
    userAgent: { type: String, default: '' },
    ip: { type: String, default: '' },
    codeHash: { type: String, required: true },
    expiresAt: { type: Date, required: true },
    lastSentAt: { type: Date, required: true },
    attempts: { type: Number, required: true, default: 0 },
    consumedAt: { type: Date, default: null },
    createdAt: { type: Date, required: true, default: Date.now },
  },
  { collection: 'loginchallenges' },
);

loginChallengeSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
loginChallengeSchema.index({ userId: 1, purpose: 1, consumedAt: 1 });

export const LoginChallengeModel: Model<LoginChallengeDoc> =
  (mongoose.models.LoginChallenge as Model<LoginChallengeDoc> | undefined) ??
  mongoose.model<LoginChallengeDoc>('LoginChallenge', loginChallengeSchema);
