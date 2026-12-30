import type { CategoryDoc } from '../../models/Category.js';

export interface CategoryDTO {
  id: string;
  name: string;
  color: string | null;
  createdAt: string;
}

export function toCategoryDTO(category: CategoryDoc): CategoryDTO {
  return {
    id: category._id.toString(),
    name: category.name,
    color: category.color ?? null,
    createdAt: category.createdAt.toISOString(),
  };
}
