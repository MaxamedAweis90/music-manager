import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../src/App';
import type { TrackDTO, TrackStorageState } from '../src/api/tracks';
import { stopTrack } from '../src/lib/player';
import {
  createSseStream,
  jsonResponse,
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
    hasCover: true,
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
    ...overrides,
  };
}

function authMe(): Response {
  return jsonResponse({ email: EMAIL });
}

describe('library page', () => {
  beforeEach(() => {
    stopTrack();
  });

  afterEach(() => {
    stopTrack();
  });

  it('shows storage-state badges, cover thumbnails, legal storage actions, and play placeholder', async () => {
    const user = userEvent.setup();
    const tracks = [
      makeTrack('t1', { title: 'Local Signal', storageState: 'local_only', hasCover: true }),
      makeTrack('t2', { title: 'DB Signal', storageState: 'db_only', hasCover: false }),
      makeTrack('t3', { title: 'Synced Signal', storageState: 'synced', hasCover: true }),
    ];
    const fetchMock = vi.fn(async (input: string): Promise<Response> => {
      if (input === '/api/v1/auth/me') return authMe();
      if (input === '/api/v1/categories') return jsonResponse({ items: [] });
      if (input.startsWith('/api/v1/tracks?')) {
        return jsonResponse({ items: tracks, nextCursor: null });
      }
      throw new Error(`Unexpected request: ${input}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    renderWithProviders(<AppRoutes />, { route: '/library' });

    expect(await screen.findByText('Local Signal')).toBeInTheDocument();
    const list = screen.getByRole('list', { name: 'Tracks' });

    const localItem = within(list).getByText('Local Signal').closest('li')!;
    expect(within(localItem).getByText('Local only')).toBeInTheDocument();
    await user.click(within(localItem).getByRole('button', { name: 'Options for Local Signal' }));
    expect(within(localItem).getByRole('menuitem', { name: /Push/ })).toBeInTheDocument();
    expect(within(localItem).getByRole('menuitem', { name: /Offload/ })).toBeInTheDocument();
    expect(within(localItem).queryByRole('menuitem', { name: /Pull/ })).not.toBeInTheDocument();
    expect(within(localItem).getByRole('menuitem', { name: /Delete/ })).toBeInTheDocument();
    const localCover = within(localItem).getByAltText('Local Signal cover art');
    expect(localCover).toHaveAttribute('src', '/api/v1/tracks/t1/cover');

    const dbItem = within(list).getByText('DB Signal').closest('li')!;
    expect(within(dbItem).getByText('DB only')).toBeInTheDocument();
    await user.click(within(dbItem).getByRole('button', { name: 'Options for DB Signal' }));
    expect(within(dbItem).getByRole('menuitem', { name: /Pull/ })).toBeInTheDocument();
    expect(within(dbItem).queryByRole('menuitem', { name: /Push/ })).not.toBeInTheDocument();
    expect(within(dbItem).queryByRole('menuitem', { name: /Offload/ })).not.toBeInTheDocument();
    expect(within(dbItem).queryByAltText('DB Signal cover art')).not.toBeInTheDocument();
    expect(within(dbItem).getByRole('img', { name: 'DB Signal cover art' })).toBeInTheDocument();

    const syncedItem = within(list).getByText('Synced Signal').closest('li')!;
    expect(within(syncedItem).getByText('Synced')).toBeInTheDocument();
    await user.click(within(syncedItem).getByRole('button', { name: 'Options for Synced Signal' }));
    expect(within(syncedItem).getByRole('menuitem', { name: /Offload/ })).toBeInTheDocument();
    expect(within(syncedItem).queryByRole('menuitem', { name: /Push/ })).not.toBeInTheDocument();
    expect(within(syncedItem).queryByRole('menuitem', { name: /Pull/ })).not.toBeInTheDocument();

    await user.click(within(localItem).getByRole('button', { name: 'Play Local Signal' }));
    const player = screen.getByRole('contentinfo', { name: 'Player' });
    expect(within(player).getByText('Local Signal')).toBeInTheDocument();
    expect(within(player).getByText('The Waves')).toBeInTheDocument();
  });

  it('loads the next page with the cursor and hides Load more at the end', async () => {
    const user = userEvent.setup();
    const requestedUrls: string[] = [];
    const fetchMock = vi.fn(async (input: string): Promise<Response> => {
      if (input === '/api/v1/auth/me') return authMe();
      if (input === '/api/v1/categories') return jsonResponse({ items: [] });
      if (input.startsWith('/api/v1/tracks?')) {
        requestedUrls.push(input);
        const params = new URL(input, 'http://localhost').searchParams;
        if (params.get('cursor') === 'next-1') {
          return jsonResponse({
            items: [makeTrack('t2', { title: 'Second Page Signal' })],
            nextCursor: null,
          });
        }
        return jsonResponse({
          items: [makeTrack('t1', { title: 'First Page Signal' })],
          nextCursor: 'next-1',
        });
      }
      throw new Error(`Unexpected request: ${input}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    renderWithProviders(<AppRoutes />, { route: '/library' });
    expect(await screen.findByText('First Page Signal')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Load more' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Load more' }));

    expect(await screen.findByText('Second Page Signal')).toBeInTheDocument();
    expect(screen.getByText('First Page Signal')).toBeInTheDocument();
    expect(requestedUrls.some((url) => url.includes('cursor=next-1'))).toBe(true);
    expect(screen.queryByRole('button', { name: 'Load more' })).not.toBeInTheDocument();
    expect(screen.getByText('End of your library')).toBeInTheDocument();
  });

  it('searches with q, filters by storage state, and clears empty filtered results', async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn(async (input: string): Promise<Response> => {
      if (input === '/api/v1/auth/me') return authMe();
      if (input === '/api/v1/categories') return jsonResponse({ items: [] });
      if (input.startsWith('/api/v1/tracks?')) {
        const params = new URL(input, 'http://localhost').searchParams;
        const q = params.get('q');
        const state = params.get('storageState');
        if (state === 'synced') {
          return jsonResponse({ items: [], nextCursor: null });
        }
        if (q === 'night' && state === 'db_only') {
          return jsonResponse({
            items: [makeTrack('t4', { title: 'Night DB Signal', storageState: 'db_only' })],
            nextCursor: null,
          });
        }
        if (q === 'night') {
          return jsonResponse({
            items: [makeTrack('t2', { title: 'Night Search Signal' })],
            nextCursor: null,
          });
        }
        if (state === 'db_only') {
          return jsonResponse({
            items: [makeTrack('t3', { title: 'DB Filter Signal', storageState: 'db_only' })],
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

    const search = screen.getByLabelText('Search tracks');
    await user.type(search, 'night');
    expect(await screen.findByText('Night Search Signal')).toBeInTheDocument();
    await waitFor(() => {
      const call = fetchMock.mock.calls.find(([input]) => {
        if (!String(input).startsWith('/api/v1/tracks?')) return false;
        return new URL(String(input), 'http://localhost').searchParams.get('q') === 'night';
      });
      expect(call).toBeTruthy();
    });

    await user.clear(search);
    await waitFor(() =>
      expect(screen.getByText('All Signal')).toBeInTheDocument(),
    );

    await user.click(screen.getByRole('button', { name: 'DB only' }));
    expect(await screen.findByText('DB Filter Signal')).toBeInTheDocument();
    await waitFor(() => {
      const call = fetchMock.mock.calls.find(([input]) => {
        if (!String(input).startsWith('/api/v1/tracks?')) return false;
        const params = new URL(String(input), 'http://localhost').searchParams;
        return params.get('storageState') === 'db_only' && !params.get('q');
      });
      expect(call).toBeTruthy();
    });

    await user.click(screen.getByRole('button', { name: 'Synced' }));
    expect(await screen.findByRole('heading', { name: 'No tracks match' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Clear search and filters' }));
    expect(await screen.findByText('All Signal')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'All' })).toHaveAttribute('aria-pressed', 'true');
  });

  it('toggles between list and grid views', async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn(async (input: string): Promise<Response> => {
      if (input === '/api/v1/auth/me') return authMe();
      if (input === '/api/v1/categories') return jsonResponse({ items: [] });
      if (input.startsWith('/api/v1/tracks?')) {
        return jsonResponse({ items: [makeTrack('t1')], nextCursor: null });
      }
      throw new Error(`Unexpected request: ${input}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    renderWithProviders(<AppRoutes />, { route: '/library' });
    await screen.findByText('Local Signal');

    const gridButton = screen.getByRole('button', { name: 'Grid view' });
    expect(screen.getByRole('button', { name: 'List view' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );
    await user.click(gridButton);
    expect(gridButton).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('list', { name: 'Tracks' })).toHaveClass('grid');
  });

  it('confirms deletion in a dialog and refreshes the library', async () => {
    const user = userEvent.setup();
    let deleted = false;
    const fetchMock = vi.fn(async (input: string, init?: RequestInit): Promise<Response> => {
      const method = init?.method ?? 'GET';
      if (input === '/api/v1/auth/me') return authMe();
      if (input === '/api/v1/categories') return jsonResponse({ items: [] });
      if (input.startsWith('/api/v1/tracks?') && method === 'GET') {
        return jsonResponse({
          items: deleted ? [] : [makeTrack('t1')],
          nextCursor: null,
        });
      }
      if (input === '/api/v1/tracks/t1' && method === 'DELETE') {
        deleted = true;
        return jsonResponse({ success: true });
      }
      throw new Error(`Unexpected request: ${method} ${input}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    renderWithProviders(<AppRoutes />, { route: '/library' });
    await screen.findByText('Local Signal');
    const row = screen.getByText('Local Signal').closest('li')!;

    await user.click(within(row).getByRole('button', { name: 'Options for Local Signal' }));
    await user.click(within(row).getByRole('menuitem', { name: /Delete/ }));
    let dialog = screen.getByRole('dialog', { name: /Delete “Local Signal”\?/ });
    expect(dialog).toBeInTheDocument();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();

    await user.click(within(row).getByRole('button', { name: 'Options for Local Signal' }));
    await user.click(within(row).getByRole('menuitem', { name: /Delete/ }));
    dialog = screen.getByRole('dialog', { name: /Delete “Local Signal”\?/ });
    await user.click(within(dialog).getByRole('button', { name: 'Delete track' }));

    expect(await screen.findByRole('heading', { name: 'Your library is waiting' })).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/tracks/t1',
      expect.objectContaining({ method: 'DELETE', credentials: 'include' }),
    );
    const notifications = screen.getByLabelText('Notifications');
    expect(within(notifications).getByText('Track deleted')).toBeInTheDocument();
  });

  it('runs a storage action, shows job progress, and updates the state badge on completion', async () => {
    const user = userEvent.setup();
    const sse = createSseStream();
    let sseOpened = false;
    let storageState: TrackStorageState = 'local_only';

    const fetchMock = vi.fn(async (input: string, init?: RequestInit): Promise<Response> => {
      const method = init?.method ?? 'GET';
      if (input === '/api/v1/auth/me') return authMe();
      if (input === '/api/v1/categories') return jsonResponse({ items: [] });
      if (input.startsWith('/api/v1/tracks?') && method === 'GET') {
        return jsonResponse({
          items: [makeTrack('t1', { storageState })],
          nextCursor: null,
        });
      }
      if (input === '/api/v1/tracks/t1/storage/offload' && method === 'POST') {
        return jsonResponse({ jobId: 'job-sync' }, 202);
      }
      if (input === '/api/v1/jobs/job-sync/events') {
        sseOpened = true;
        return sse.response;
      }
      throw new Error(`Unexpected request: ${method} ${input}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    renderWithProviders(<AppRoutes />, { route: '/library' });
    await screen.findByText('Local Signal');
    const row = screen.getByText('Local Signal').closest('li')!;
    await user.click(within(row).getByRole('button', { name: 'Options for Local Signal' }));
    await user.click(within(row).getByRole('menuitem', { name: /Offload/ }));

    await waitFor(() => expect(sseOpened).toBe(true));
    expect(await screen.findByText('Offloading… 0%')).toBeInTheDocument();

    await act(async () => {
      sse.send('queued', { jobId: 'job-sync', stage: 'queued', progress: 25 });
    });
    expect(await screen.findByText('Offloading… 25%')).toBeInTheDocument();

    storageState = 'db_only';
    await act(async () => {
      sse.send('completed', {
        jobId: 'job-sync',
        stage: 'completed',
        progress: 100,
        trackId: 't1',
      });
    });

    const updatedRow = screen.getByText('Local Signal').closest('li')!;
    expect(await within(updatedRow).findByText('DB only')).toBeInTheDocument();
    await user.click(within(updatedRow).getByRole('button', { name: 'Options for Local Signal' }));
    expect(within(updatedRow).getByRole('menuitem', { name: /Pull/ })).toBeInTheDocument();
    const notifications = screen.getByLabelText('Notifications');
    expect(within(notifications).getByText('Offloaded local files')).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/jobs/job-sync/events',
      expect.objectContaining({
        method: 'GET',
        credentials: 'include',
        headers: { Accept: 'text/event-stream' },
      }),
    );
  });
});
