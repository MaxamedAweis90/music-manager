import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../src/App';
import { playTrack, stopTrack } from '../src/lib/player';
import { errorResponse, jsonResponse, renderWithProviders } from './testUtils';

const EMAIL = 'owner@example.com';

describe('app shell', () => {
  beforeEach(() => {
    stopTrack();
  });

  it('shows navigation, account email, player placeholder, and signs out', async () => {
    const user = userEvent.setup();
    let signedOut = false;

    const fetchMock = vi.fn(async (input: string, init?: RequestInit): Promise<Response> => {
      const method = init?.method ?? 'GET';
      if (input === '/api/v1/categories') return jsonResponse({ items: [] });
      if (input === '/api/v1/auth/me') {
        return signedOut
          ? errorResponse(401, 'UNAUTHENTICATED', 'Authentication required')
          : jsonResponse({ email: EMAIL });
      }
      if (input === '/api/v1/auth/logout' && method === 'POST') {
        signedOut = true;
        return jsonResponse({ success: true });
      }
      throw new Error(`Unexpected request: ${method} ${input}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    renderWithProviders(<AppRoutes />, { route: '/library' });

    expect(await screen.findByRole('heading', { name: 'Library' })).toBeInTheDocument();
    expect(screen.getAllByText('UgaasWave').length).toBeGreaterThan(0);

    const nav = screen.getByRole('navigation', { name: 'Main' });
    const links: Array<[string, string]> = [
      ['Library', '/library'],
      ['Import', '/import'],
      ['Playlists', '/playlists'],
      ['Settings', '/settings'],
    ];
    for (const [label, href] of links) {
      expect(within(nav).getByRole('link', { name: label })).toHaveAttribute('href', href);
    }
    expect(within(nav).getByRole('link', { name: 'Library' })).toHaveAttribute(
      'aria-current',
      'page',
    );

    expect(screen.getByText(EMAIL)).toBeInTheDocument();

    expect(screen.queryByRole('contentinfo', { name: 'Player' })).not.toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Sign out' }));

    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByText('You have been signed out.')).toBeInTheDocument(),
    );
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/auth/logout',
      expect.objectContaining({ method: 'POST', credentials: 'include' }),
    );
  });


  it('shows the floating player for the last played track and stops it', async () => {
    const user = userEvent.setup();
    playTrack({ id: 't1', title: 'Midnight Signal', artist: 'The Waves' });
    const fetchMock = vi.fn(async (input: string): Promise<Response> => {
      if (input === '/api/v1/categories') return jsonResponse({ items: [] });
      if (input === '/api/v1/auth/me') {
        return jsonResponse({ email: EMAIL });
      }
      throw new Error(`Unexpected request: ${input}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    renderWithProviders(<AppRoutes />, { route: '/library' });

    await screen.findByRole('heading', { name: 'Library' });
    const player = screen.getByRole('contentinfo', { name: 'Player' });
    expect(within(player).getByText('Midnight Signal')).toBeInTheDocument();
    expect(within(player).getByText('The Waves')).toBeInTheDocument();
    expect(within(player).getByRole('button', { name: 'Pause' })).toBeInTheDocument();
    expect(
      within(player).getByRole('button', { name: 'Playback mode: Off' }),
    ).toBeInTheDocument();
    expect(within(player).getByRole('button', { name: 'Mute' })).toBeInTheDocument();
    expect(within(player).getByRole('slider', { name: 'Volume' })).toBeInTheDocument();

    await user.click(within(player).getByRole('button', { name: 'Stop playback' }));

    expect(screen.queryByRole('contentinfo', { name: 'Player' })).not.toBeInTheDocument();
  });

  it('expands to the full player with queue, lyrics, disc-only mode, and stop', async () => {
    const user = userEvent.setup();
    const current = {
      id: 't1',
      title: 'Midnight Signal',
      artist: 'The Waves',
      album: 'Night Drive',
      durationSec: 215,
      lyrics: 'First line\nSecond line',
    };
    const second = { id: 't2', title: 'Second Wind', artist: 'New Dawn', durationSec: 184 };
    const third = {
      id: 't3',
      title: 'Afterglow',
      artist: 'The Waves',
      album: 'Night Drive',
      durationSec: 241,
    };
    playTrack(current, { queue: [current, second, third] });
    const fetchMock = vi.fn(async (input: string): Promise<Response> => {
      if (input === '/api/v1/categories') return jsonResponse({ items: [] });
      if (input === '/api/v1/auth/me') {
        return jsonResponse({ email: EMAIL });
      }
      throw new Error(`Unexpected request: ${input}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    renderWithProviders(<AppRoutes />, { route: '/library' });

    await screen.findByRole('heading', { name: 'Library' });
    const mini = screen.getByRole('contentinfo', { name: 'Player' });
    await user.click(within(mini).getByRole('button', { name: 'Open full player' }));

    const dialog = screen.getByRole('dialog', { name: 'Now playing' });
    expect(screen.queryByRole('contentinfo', { name: 'Player' })).not.toBeInTheDocument();
    expect(within(dialog).getByRole('heading', { name: 'Midnight Signal' })).toBeInTheDocument();
    expect(within(dialog).getByText('Night Drive')).toBeInTheDocument();
    const modeButton = within(dialog).getByRole('button', { name: 'Playback mode: Off' });
    expect(modeButton).toBeInTheDocument();
    await user.click(modeButton);
    expect(
      within(dialog).getByRole('button', { name: 'Playback mode: Repeat one' }),
    ).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Playback mode: Repeat one' }));
    expect(
      within(dialog).getByRole('button', { name: 'Playback mode: Off' }),
    ).toBeInTheDocument();
    expect(within(dialog).getByRole('slider', { name: 'Volume' })).toBeInTheDocument();

    expect(within(dialog).getByText('Second Wind')).toBeInTheDocument();
    expect(within(dialog).getByText('3:04')).toBeInTheDocument();

    const gridButton = within(dialog).getByRole('button', { name: 'Grid view' });
    await user.click(gridButton);
    expect(gridButton).toHaveAttribute('aria-pressed', 'true');
    await user.click(within(dialog).getByRole('button', { name: 'List view' }));
    expect(within(dialog).getByRole('button', { name: 'List view' })).toHaveAttribute(
      'aria-pressed',
      'true',
    );

    await user.click(within(dialog).getByRole('button', { name: /Second Wind/ }));
    expect(within(dialog).getByRole('heading', { name: 'Second Wind' })).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Next track' }));
    expect(within(dialog).getByRole('heading', { name: 'Afterglow' })).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Previous track' }));
    expect(within(dialog).getByRole('heading', { name: 'Second Wind' })).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Lyrics' }));
    expect(within(dialog).getByText('No lyrics for this track.')).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: /Queue/ }));
    await user.click(within(dialog).getByRole('button', { name: /Midnight Signal/ }));
    await user.click(within(dialog).getByRole('button', { name: 'Lyrics' }));
    expect(within(dialog).getByText(/First line/)).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Pause' }));
    expect(within(dialog).getByRole('button', { name: 'Play' })).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Disc only' }));
    expect(
      within(dialog).getByRole('img', { name: 'Midnight Signal cover art' }),
    ).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: 'Pause' })).not.toBeInTheDocument();
    expect(
      within(dialog).queryByRole('heading', { name: 'Midnight Signal' }),
    ).not.toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Show controls' }));
    expect(within(dialog).getByRole('heading', { name: 'Midnight Signal' })).toBeInTheDocument();

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog', { name: 'Now playing' })).not.toBeInTheDocument();
    const reopenedMini = screen.getByRole('contentinfo', { name: 'Player' });
    await user.click(within(reopenedMini).getByRole('button', { name: 'Open full player' }));

    const dialogAgain = screen.getByRole('dialog', { name: 'Now playing' });
    await user.click(within(dialogAgain).getByRole('button', { name: 'Stop playback' }));
    expect(screen.queryByRole('dialog', { name: 'Now playing' })).not.toBeInTheDocument();
    expect(screen.queryByRole('contentinfo', { name: 'Player' })).not.toBeInTheDocument();
  });

  it('shows playlist playback options for playlist queues and controls volume in the expanded player', async () => {
    const user = userEvent.setup();
    const current = {
      id: 't1',
      title: 'Midnight Signal',
      artist: 'The Waves',
      durationSec: 215,
    };
    const second = { id: 't2', title: 'Second Wind', artist: 'New Dawn', durationSec: 184 };
    playTrack(current, {
      queue: [current, second],
      queueKind: 'playlist',
    });
    const fetchMock = vi.fn(async (input: string): Promise<Response> => {
      if (input === '/api/v1/categories') return jsonResponse({ items: [] });
      if (input === '/api/v1/auth/me') return jsonResponse({ email: EMAIL });
      throw new Error(`Unexpected request: ${input}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    renderWithProviders(<AppRoutes />, { route: '/library' });
    await screen.findByRole('heading', { name: 'Library' });
    await user.click(
      within(screen.getByRole('contentinfo', { name: 'Player' })).getByRole('button', {
        name: 'Open full player',
      }),
    );

    const dialog = screen.getByRole('dialog', { name: 'Now playing' });
    const modeButton = within(dialog).getByRole('button', { name: 'Playback mode: Off' });

    await user.click(modeButton);
    expect(
      within(dialog).getByRole('button', { name: 'Playback mode: Repeat one' }),
    ).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Playback mode: Repeat one' }));
    expect(
      within(dialog).getByRole('button', { name: 'Playback mode: Loop playlist' }),
    ).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Playback mode: Loop playlist' }));
    expect(
      within(dialog).getByRole('button', { name: 'Playback mode: Random play' }),
    ).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Playback mode: Random play' }));
    expect(
      within(dialog).getByRole('button', { name: 'Playback mode: Off' }),
    ).toBeInTheDocument();

    const slider = within(dialog).getByRole('slider', { name: 'Volume' }) as HTMLInputElement;
    fireEvent.change(slider, { target: { value: '0.35' } });
    expect(slider.value).toBe('0.35');
    expect(within(dialog).getByText('35%')).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Mute' }));
    expect(within(dialog).getByRole('button', { name: 'Unmute' })).toBeInTheDocument();
    expect(slider.value).toBe('0');
    expect(within(dialog).getByText('0%')).toBeInTheDocument();
  });

  it('redirects to sign in when there is no session', async () => {
    const fetchMock = vi.fn(async (input: string): Promise<Response> => {
      if (input === '/api/v1/categories') return jsonResponse({ items: [] });
      if (input === '/api/v1/auth/me') {
        return errorResponse(401, 'UNAUTHENTICATED', 'Authentication required');
      }
      throw new Error(`Unexpected request: ${input}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    renderWithProviders(<AppRoutes />, { route: '/settings' });

    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/auth/me',
      expect.objectContaining({ credentials: 'include' }),
    );
  });
});
