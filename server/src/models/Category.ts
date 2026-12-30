import mongoose, { type Model, type Types } from 'mongoose';

export interface CategoryDoc {
  _id: Types.ObjectId;
  name: string;
  color: string | null;
  createdAt: Date;
}

const categorySchema = new mongoose.Schema<CategoryDoc>(
  {
    name: { type: String, required: true, trim: true, maxlength: 80 },
    color: {
      type: String,
      default: null,
      match: /^#[0-9a-fA-F]{6}$/,
    },
  },
  {
    timestamps: { createdAt: true, updatedAt: false },
    collection: 'categories',
  },
);

// Category names are unique case-insensitively within the single-user library.
categorySchema.index(
  { name: 1 },
  { unique: true, collation: { locale: 'en', strength: 2 } },
);

export const CategoryModel: Model<CategoryDoc> =
  (mongoose.models.Category as Model<CategoryDoc> | undefined) ??
  mongoose.model<CategoryDoc>('Category', categorySchema);
