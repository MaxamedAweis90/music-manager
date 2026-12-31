import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../src/App';
import type { CategoryDTO } from '../src/api/categories';
import type { TrackDTO } from '../src/api/tracks';
import { stopTrack } from '../src/lib/player';
import {
  jsonResponse,
  parseBody,
  renderWithProviders,
} from './testUtils';

const EMAIL = 'owner@example.com';
const CREATED_AT = '2026-12-29T12:00:00.000Z';

function makeTrack(id: string, overrides: Partial<TrackDTO> = {}): TrackDTO {
  return {
    id,
    title: 'Local Signal',
    artist: 'The Waves',
    album: 'Night Drive',
    durationSec: 215,
    format: 'mp3',
    bitrateKbps: 192,
    sizeBytes: 5_242_880,
    sha256: 'a'.repeat(64),
    sourceUrl: 'https://www.youtube.com/watch?v=fixture',
    sourceId: 'fixture',
    preset: 'mp3_192',
    storageState: 'local_only',
    categoryIds: [],
    hasCover: false,
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
    ...overrides,
  };
}

function makeCategory(id: string, name: string, color: string | null = null): CategoryDTO {
  return { id, name, color, createdAt: CREATED_AT };
}

describe('library categories', () => {
  beforeEach(() => {
    stopTrack();
  });

  afterEach(() => {
    stopTrack();
  });

  it('assigns categories to a track through the category picker', async () => {
    const user = userEvent.setup();
    const categories = [
      makeCategory('c1', 'Focus', '#ff5c82'),
      makeCategory('c2', 'Night', '#7db7ff'),
    ];
    let track = makeTrack('t1');
    let patchBody: unknown = null;

    const fetchMock = vi.fn(async (input: string, init?: RequestInit): Promise<Response> => {
      const method = init?.method ?? 'GET';
      if (input === '/api/v1/auth/me') return jsonResponse({ email: EMAIL });
      if (input === '/api/v1/categories' && method === 'GET') {
        return jsonResponse({ items: categories });
      }
      if (input.startsWith('/api/v1/tracks?') && method === 'GET') {
        return jsonResponse({ items: [track], nextCursor: null });
      }
      if (input === '/api/v1/tracks/t1' && method === 'PATCH') {
        patchBody = parseBody(init);
        track = {
          ...track,
          categoryIds: (patchBody as { categoryIds: string[] }).categoryIds,
        };
        return jsonResponse({ track });
      }
      throw new Error(`Unexpected request: ${method} ${input}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    renderWithProviders(<AppRoutes />, { route: '/library' });
    expect(await screen.findByText('Local Signal')).toBeInTheDocument();
    expect(screen.getByText('Local Signal').closest('li')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Options for Local Signal' }));
    await user.click(
      screen.getByRole('menuitem', { name: 'Edit categories for Local Signal' }),
    );
    const dialog = screen.getByRole('dialog', { name: 'Categories for Local Signal' });
    expect(within(dialog).getByRole('checkbox', { name: 'Focus' })).not.toBeChecked();
    await user.click(within(dialog).getByRole('checkbox', { name: 'Focus' }));
    await user.click(within(dialog).getByRole('button', { name: 'Save categories' }));

    await waitFor(() => expect(patchBody).toEqual({ categoryIds: ['c1'] }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog', { name: 'Categories for Local Signal' })).not.toBeInTheDocument(),
    );
    const row = screen.getByText('Local Signal').closest('li')!;
    expect(await within(row).findByText('Focus')).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/tracks/t1',
      expect.objectContaining({ method: 'PATCH', credentials: 'include' }),
    );
  });

  it('filters by category and sends server-side sort choices', async () => {
    const user = userEvent.setup();
    const categories = [
      makeCategory('c1', 'Focus', '#ff5c82'),
      makeCategory('c2', 'Night', '#7db7ff'),
    ];
    const requests: string[] = [];

    const fetchMock = vi.fn(async (input: string): Promise<Response> => {
      if (input === '/api/v1/auth/me') return jsonResponse({ email: EMAIL });
      if (input === '/api/v1/categories') {
        return jsonResponse({ items: categories });
      }
      if (input.startsWith('/api/v1/tracks?')) {
        requests.push(input);
        const params = new URL(input, 'http://localhost').searchParams;
        if (params.get('categoryId') === 'c1' && params.get('sort') === 'title:asc') {
          return jsonResponse({
            items: [makeTrack('t2', { title: 'Focus Sorted Signal', categoryIds: ['c1'] })],
            nextCursor: null,
          });
        }
        if (params.get('categoryId') === 'c1') {
          return jsonResponse({
            items: [makeTrack('t3', { title: 'Focus Signal', categoryIds: ['c1'] })],
            nextCursor: null,
          });
        }
        return jsonResponse({
          items: [makeTrack('t1', { title: 'All Signal' })],
          nextCursor: null,
        });
      }
      throw new Error(`Unexpected request: ${input}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    renderWithProviders(<AppRoutes />, { route: '/library' });
    expect(await screen.findByText('All Signal')).toBeInTheDocument();

    const categoryGroup = screen.getByRole('group', { name: 'Category' });
    await user.click(within(categoryGroup).getByRole('button', { name: 'Focus' }));
    expect(await screen.findByText('Focus Signal')).toBeInTheDocument();
    await waitFor(() => {
      expect(
        requests.some((url) => {
          const params = new URL(url, 'http://localhost').searchParams;
          return params.get('categoryId') === 'c1';
        }),
      ).toBe(true);
    });

    await user.selectOptions(screen.getByLabelText('Sort'), 'title:asc');
    expect(await screen.findByText('Focus Sorted Signal')).toBeInTheDocument();
    await waitFor(() => {
      expect(
        requests.some((url) => {
          const params = new URL(url, 'http://localhost').searchParams;
          return params.get('categoryId') === 'c1' && params.get('sort') === 'title:asc';
        }),
      ).toBe(true);
    });

    await user.selectOptions(screen.getByLabelText('Sort'), 'createdAt:desc');
    await user.click(screen.getByRole('button', { name: 'All categories' }));
    expect(await screen.findByText('All Signal')).toBeInTheDocument();
  });

  it('creates, renames, and deletes categories from the manager', async () => {
    const user = userEvent.setup();
    let categories = [makeCategory('c1', 'Focus', '#ff5c82')];

    const fetchMock = vi.fn(async (input: string, init?: RequestInit): Promise<Response> => {
      const method = init?.method ?? 'GET';
      if (input === '/api/v1/auth/me') return jsonResponse({ email: EMAIL });
      if (input === '/api/v1/categories' && method === 'GET') {
        return jsonResponse({ items: categories });
      }
      if (input === '/api/v1/categories' && method === 'POST') {
        const body = parseBody<{ name: string; color: string }>(init);
        const created = makeCategory('c2', body.name, body.color);
        categories = [...categories, created];
        return jsonResponse({ category: created }, 201);
      }
      if (input === '/api/v1/categories/c1' && method === 'PATCH') {
        const body = parseBody<{ name: string }>(init);
        categories = categories.map((category) =>
          category.id === 'c1' ? { ...category, name: body.name } : category,
        );
        return jsonResponse({ category: categories.find((item) => item.id === 'c1') });
      }
      if (input === '/api/v1/categories/c2' && method === 'DELETE') {
        categories = categories.filter((category) => category.id !== 'c2');
        return jsonResponse({ success: true });
      }
      if (input.startsWith('/api/v1/tracks?')) {
        return jsonResponse({ items: [], nextCursor: null });
      }
      throw new Error(`Unexpected request: ${method} ${input}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    renderWithProviders(<AppRoutes />, { route: '/library' });
    await screen.findByRole('heading', { name: 'Your library is waiting' });

    await user.click(screen.getByRole('button', { name: 'Manage categories' }));
    const manager = screen.getByRole('dialog', { name: 'Manage categories' });
    await user.type(within(manager).getByLabelText('New category'), 'Ambient');
    await user.click(within(manager).getByRole('button', { name: 'Add category' }));
    expect(await within(manager).findByText('Ambient')).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/categories',
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ name: 'Ambient', color: '#ff5c82' }),
      }),
    );

    await user.click(within(manager).getByRole('button', { name: 'Rename Focus' }));
    const renameInput = within(manager).getByLabelText('Rename Focus');
    await user.clear(renameInput);
    await user.type(renameInput, 'Deep Focus');
    await user.click(within(manager).getByRole('button', { name: 'Save name' }));
    expect(await within(manager).findByText('Deep Focus')).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/categories/c1',
      expect.objectContaining({
        method: 'PATCH',
        body: JSON.stringify({ name: 'Deep Focus' }),
      }),
    );

    await user.click(within(manager).getByRole('button', { name: 'Delete Ambient' }));
    const confirm = screen.getByRole('dialog', { name: 'Delete “Ambient”?' });
    await user.click(within(confirm).getByRole('button', { name: 'Delete category' }));
    await waitFor(() =>
      expect(within(manager).queryByText('Ambient')).not.toBeInTheDocument(),
    );
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/categories/c2',
      expect.objectContaining({ method: 'DELETE', credentials: 'include' }),
    );
  });
});
