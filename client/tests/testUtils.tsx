import { QueryClientProvider } from '@tanstack/react-query';
import { render, type RenderResult } from '@testing-library/react';
import type { ReactElement } from 'react';
import { MemoryRouter } from 'react-router-dom';
import { createQueryClient } from '../src/api/queryClient';

export function jsonResponse(body: unknown, status = 200): Response {
  return {
    ok: status >= 200 && status < 300,
    status,
    headers: {
      get: (name: string) => (name.toLowerCase() === 'content-type' ? 'application/json' : null),
    },
    json: async () => body,
  } as unknown as Response;
}

export function errorResponse(
  status: number,
  code: string,
  message: string,
  details?: unknown,
): Response {
  return jsonResponse(
    { error: { code, message, ...(details !== undefined ? { details } : {}) } },
    status,
  );
}

export function parseBody<T = Record<string, unknown>>(init?: RequestInit): T {
  if (typeof init?.body !== 'string') {
    throw new Error('Expected a JSON string request body');
  }
  return JSON.parse(init.body) as T;
}

export interface RenderWithProvidersResult extends RenderResult {
  queryClient: ReturnType<typeof createQueryClient>;
}

export function renderWithProviders(
  ui: ReactElement,
  options: { route?: string } = {},
): RenderWithProvidersResult {
  const queryClient = createQueryClient();
  const result = render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[options.route ?? '/']}>{ui}</MemoryRouter>
    </QueryClientProvider>,
  );
  return { ...result, queryClient };
}
