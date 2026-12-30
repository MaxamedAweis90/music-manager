import { Types, type HydratedDocument } from 'mongoose';
import { AppError } from '../../errors/AppError.js';
import { CategoryModel, type CategoryDoc } from '../../models/Category.js';
import { TrackModel } from '../../models/Track.js';
import { toCategoryDTO, type CategoryDTO } from './categoryDto.js';

const CATEGORY_NOT_FOUND_MESSAGE = 'Category not found';

function categoryNotFound(): AppError {
  return new AppError(404, 'CATEGORY_NOT_FOUND', CATEGORY_NOT_FOUND_MESSAGE);
}

function categoryExists(name = 'A category with that name already exists'): AppError {
  return new AppError(409, 'CATEGORY_EXISTS', name);
}

function toObjectId(value: string): Types.ObjectId {
  return new Types.ObjectId(value);
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function isDuplicateKeyError(error: unknown): boolean {
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { code?: unknown }).code === 11000
  );
}

async function assertNameAvailable(name: string, exceptId?: string): Promise<void> {
  const filter: Record<string, unknown> = {
    name: new RegExp(`^${escapeRegex(name)}$`, 'i'),
  };
  if (exceptId) filter._id = { $ne: toObjectId(exceptId) };
  const existing = await CategoryModel.findOne(filter).collation({
    locale: 'en',
    strength: 2,
  });
  if (existing) throw categoryExists();
}

export interface CreateCategoryInput {
  name: string;
  color?: string | null;
}

export interface UpdateCategoryInput {
  name?: string;
  color?: string | null;
}

export async function listCategories(): Promise<CategoryDTO[]> {
  const categories = await CategoryModel.find()
    .sort({ name: 1, _id: 1 })
    .collation({ locale: 'en', strength: 2 })
    .exec();
  return categories.map(toCategoryDTO);
}

export async function createCategory(input: CreateCategoryInput): Promise<CategoryDTO> {
  await assertNameAvailable(input.name);
  try {
    const category = await CategoryModel.create({
      name: input.name,
      ...(input.color !== undefined ? { color: input.color } : {}),
    });
    return toCategoryDTO(category);
  } catch (error) {
    if (isDuplicateKeyError(error)) throw categoryExists();
    throw error;
  }
}

export async function updateCategory(
  id: string,
  input: UpdateCategoryInput,
): Promise<CategoryDTO> {
  if (input.name !== undefined) {
    await assertNameAvailable(input.name, id);
  }

  const set: Partial<Pick<CategoryDoc, 'name' | 'color'>> = {};
  if (input.name !== undefined) set.name = input.name;
  if (input.color !== undefined) set.color = input.color;

  try {
    const category = await CategoryModel.findByIdAndUpdate(
      toObjectId(id),
      { $set: set },
      { returnDocument: 'after', runValidators: true },
    ).exec();
    if (!category) throw categoryNotFound();
    return toCategoryDTO(category);
  } catch (error) {
    if (isDuplicateKeyError(error)) throw categoryExists();
    throw error;
  }
}

/**
 * Deletes the category and removes it from every track that referenced it.
 */
export async function deleteCategory(id: string): Promise<void> {
  const categoryId = toObjectId(id);
  const deleted = await CategoryModel.findByIdAndDelete(categoryId).exec();
  if (!deleted) throw categoryNotFound();
  await TrackModel.updateMany(
    { categoryIds: categoryId },
    { $pull: { categoryIds: categoryId } },
  ).exec();
}

export async function findCategoryOrThrow(
  id: string,
): Promise<HydratedDocument<CategoryDoc>> {
  const category = await CategoryModel.findById(toObjectId(id)).exec();
  if (!category) throw categoryNotFound();
  return category;
}
