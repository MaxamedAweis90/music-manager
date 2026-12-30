import { apiRequest } from './http';

export interface CategoryDTO {
  id: string;
  name: string;
  color: string | null;
  createdAt: string;
}

export interface CategoryListResponse {
  items: CategoryDTO[];
}

export interface CategoryResponse {
  category: CategoryDTO;
}

export interface CreateCategoryInput {
  name: string;
  color?: string | null;
}

export interface UpdateCategoryInput {
  name?: string;
  color?: string | null;
}

export const categoryKeys = {
  all: ['categories'] as const,
  list: () => ['categories', 'list'] as const,
};

export const categoriesApi = {
  list(signal?: AbortSignal): Promise<CategoryListResponse> {
    return apiRequest<CategoryListResponse>('/categories', { signal });
  },

  create(input: CreateCategoryInput): Promise<CategoryResponse> {
    return apiRequest<CategoryResponse>('/categories', {
      method: 'POST',
      body: input,
    });
  },

  update(id: string, input: UpdateCategoryInput): Promise<CategoryResponse> {
    return apiRequest<CategoryResponse>(`/categories/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: input,
    });
  },

  remove(id: string): Promise<{ success: boolean }> {
    return apiRequest<{ success: boolean }>(`/categories/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },
};
