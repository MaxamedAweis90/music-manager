import { act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../src/App';
import { MiniPlayerHost } from '../src/components/MiniPlayerHost';
import { requestToggleMiniPlayer } from '../src/lib/miniPlayer';
import {
  MINI_CARD_POSITION_STORAGE_KEY,
  MINI_PLAYER_COMMAND_EVENT,
  MINI_PLAYER_STATE_EVENT,
  MINI_WINDOW_VISIBILITY_EVENT,
} from '../src/lib/miniPlayer';
import {
  playTrack,
  resetPlayerStore,
  usePlayerStore,
} from '../src/lib/player';
import MiniPlayerPage from '../src/pages/MiniPlayerPage';
import { jsonResponse, renderWithProviders } from './testUtils';

const TRACK = {
  id: 't1',
  title: 'Midnight Signal',
  artist: 'The Waves',
  durationSec: 215,
};

const EMAIL = 'owner@example.com';

function mockShellFetch() {
  return vi.fn(async (input: string): Promise<Response> => {
    if (input === '/api/v1/categories') return jsonResponse({ items: [] });
    if (input === '/api/v1/auth/me') return jsonResponse({ email: EMAIL });
    if (input === '/api/v1/player/session') return jsonResponse({ session: null });
    throw new Error(`Unexpected request: ${input}`);
  });
}

function pointerEvent(type: string, props: { clientX?: number; clientY?: number } = {}) {
  const event = new MouseEvent(type, {
    bubbles: true,
    cancelable: true,
    button: 0,
    clientX: props.clientX ?? 0,
    clientY: props.clientY ?? 0,
  });
  Object.defineProperties(event, {
    pointerId: { value: 1 },
    pointerType: { value: 'mouse' },
  });
  return event;
}

interface FakeTauriListener {
  (event: { payload: unknown }): void;
}

function createFakeTauri() {
  const listeners = new Map<string, Set<FakeTauriListener>>();
  let miniVisible = false;
  const invoke = vi.fn(
    async (command: string, args?: Record<string, unknown>): Promise<unknown> => {
      if (command === 'get_mini_visible') return miniVisible;
      if (command === 'toggle_mini_window') {
        miniVisible = !miniVisible;
        return miniVisible;
      }
      if (command === 'set_mini_visible') {
        miniVisible = Boolean(args?.visible);
        return miniVisible;
      }
      return null;
    },
  );
  const emit = vi.fn(async (event: string, payload?: unknown) => {
    const handlers = listeners.get(event);
    if (!handlers) return;
    for (const handler of Array.from(handlers)) {
      handler({ payload });
    }
  });
  const listen = vi.fn(
    async (event: string, handler: FakeTauriListener): Promise<() => void> => {
      let set = listeners.get(event);
      if (!set) {
        set = new Set();
        listeners.set(event, set);
      }
      set.add(handler);
      return () => {
        set?.delete(handler);
      };
    },
  );
  const fake = {
    core: { invoke },
    event: { emit, listen },
  };
  return { fake, invoke, emit, listen, listeners };
}

function emitTauriEvent(
  listeners: Map<string, Set<FakeTauriListener>>,
  event: string,
  payload: unknown,
): void {
  const handlers = listeners.get(event);
  if (!handlers) return;
  for (const handler of Array.from(handlers)) {
    handler({ payload });
  }
}

beforeEach(() => {
  resetPlayerStore();
  window.localStorage.clear();
});

afterEach(() => {
  Reflect.deleteProperty(window, '__TAURI__');
  Reflect.deleteProperty(window, 'documentPictureInPicture');
  document.getElementById('test-pip-style')?.remove();
});

describe('mini player button and fallback card', () => {
  it('opens the draggable mini card from the player bar, controls playback, and closes', async () => {
    const user = userEvent.setup();
    vi.stubGlobal('fetch', mockShellFetch());
    playTrack(TRACK);

    renderWithProviders(<AppRoutes />, { route: '/library' });
    await screen.findByRole('heading', { name: 'Library' });

    const player = screen.getByRole('contentinfo', { name: 'Player' });
    const openButton = within(player).getByRole('button', { name: 'Open mini player' });
    expect(openButton).toHaveAttribute('aria-pressed', 'false');

    await user.click(openButton);

    const mini = screen.getByRole('region', { name: 'Mini player' });
    expect(within(mini).getByText('Midnight Signal')).toBeInTheDocument();
    expect(within(mini).getByText('The Waves')).toBeInTheDocument();
    expect(within(mini).getByRole('button', { name: 'Pause' })).toBeInTheDocument();
    expect(
      within(mini).getByRole('button', { name: 'Playback mode: Off' }),
    ).toBeInTheDocument();
    expect(within(mini).getByRole('slider', { name: 'Volume' })).toBeInTheDocument();

    expect(
      within(player).getByRole('button', { name: 'Close mini player' }),
    ).toHaveAttribute('aria-pressed', 'true');

    const card = screen.getByTestId('mini-player-card');
    const handle = within(mini).getByTestId('mini-player-drag-handle');
    const startLeft = card.style.left;
    const startTop = card.style.top;

    fireEvent(handle, pointerEvent('pointerdown', { clientX: 700, clientY: 460 }));
    fireEvent(handle, pointerEvent('pointermove', { clientX: 600, clientY: 400 }));
    fireEvent(handle, pointerEvent('pointerup', { clientX: 600, clientY: 400 }));

    expect(card.style.left).not.toBe(startLeft);
    expect(card.style.top).not.toBe(startTop);
    const stored = JSON.parse(
      window.localStorage.getItem(MINI_CARD_POSITION_STORAGE_KEY) ?? '{}',
    ) as { x?: number; y?: number };
    expect(stored.x).toBe(Number.parseInt(card.style.left, 10));
    expect(stored.y).toBe(Number.parseInt(card.style.top, 10));

    await user.click(within(mini).getByRole('button', { name: 'Pause' }));
    expect(usePlayerStore.getState().isPlaying).toBe(false);
    expect(within(mini).getByRole('button', { name: 'Play' })).toBeInTheDocument();

    await user.click(within(mini).getByRole('button', { name: 'Close mini window' }));
    expect(screen.queryByRole('region', { name: 'Mini player' })).not.toBeInTheDocument();
    expect(
      within(player).getByRole('button', { name: 'Open mini player' }),
    ).toBeInTheDocument();
  });

  it('toggles mini mode with Shift+M without muting playback', async () => {
    vi.stubGlobal('fetch', mockShellFetch());
    playTrack(TRACK);

    renderWithProviders(<AppRoutes />, { route: '/library' });
    await screen.findByRole('heading', { name: 'Library' });

    fireEvent.keyDown(window, { key: 'M', shiftKey: true });
    expect(await screen.findByRole('region', { name: 'Mini player' })).toBeInTheDocument();
    expect(usePlayerStore.getState().muted).toBe(false);

    fireEvent.keyDown(window, { key: 'M', shiftKey: true });
    expect(screen.queryByRole('region', { name: 'Mini player' })).not.toBeInTheDocument();
  });

  it('closes the mini card and stops playback when stop is pressed in the mini player', async () => {
    const user = userEvent.setup();
    vi.stubGlobal('fetch', mockShellFetch());
    playTrack(TRACK);

    renderWithProviders(<AppRoutes />, { route: '/library' });
    await screen.findByRole('heading', { name: 'Library' });

    await user.click(
      within(screen.getByRole('contentinfo', { name: 'Player' })).getByRole('button', {
        name: 'Open mini player',
      }),
    );
    const mini = screen.getByRole('region', { name: 'Mini player' });
    await user.click(within(mini).getByRole('button', { name: 'Stop playback' }));

    expect(usePlayerStore.getState().track).toBeNull();
    expect(screen.queryByRole('region', { name: 'Mini player' })).not.toBeInTheDocument();
    expect(screen.queryByRole('contentinfo', { name: 'Player' })).not.toBeInTheDocument();
  });
});

describe('mini player document picture-in-picture', () => {
  it('opens an always-on-top PiP window with the mini panel and copied styles', async () => {
    const user = userEvent.setup();
    vi.stubGlobal('fetch', mockShellFetch());

    const style = document.createElement('style');
    style.id = 'test-pip-style';
    style.textContent = '.pip-test { color: red; }';
    document.head.appendChild(style);

    const pipDoc = document.implementation.createHTMLDocument('UgaasWave Mini');
    const pipWindow = {
      document: pipDoc,
      close: vi.fn(),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    };
    const requestWindow = vi.fn(async () => pipWindow);
    Object.defineProperty(window, 'documentPictureInPicture', {
      configurable: true,
      value: { requestWindow, window: null },
    });

    playTrack(TRACK);
    renderWithProviders(<AppRoutes />, { route: '/library' });
    await screen.findByRole('heading', { name: 'Library' });

    const player = screen.getByRole('contentinfo', { name: 'Player' });
    await user.click(within(player).getByRole('button', { name: 'Open mini player' }));

    expect(requestWindow).toHaveBeenCalledWith({ width: 360, height: 260 });
    await waitFor(() => {
      expect(pipDoc.querySelector('[aria-label="Mini player"]')).not.toBeNull();
    });
    expect(pipDoc.body.textContent).toContain('Midnight Signal');
    expect(pipDoc.getElementById('test-pip-style')).not.toBeNull();
    expect(pipDoc.body.style.background).not.toBe('');

    const pipPause = pipDoc.querySelector<HTMLButtonElement>('button[aria-label="Pause"]');
    expect(pipPause).not.toBeNull();
    await act(async () => {
      pipPause?.click();
    });
    expect(usePlayerStore.getState().isPlaying).toBe(false);

    await user.click(
      within(player).getByRole('button', { name: 'Close mini player' }),
    );
    expect(pipWindow.close).toHaveBeenCalledTimes(1);
    await waitFor(() => {
      expect(pipDoc.querySelector('[aria-label="Mini player"]')).toBeNull();
    });
  });

  it('falls back to the floating mini card when PiP is rejected', async () => {
    const user = userEvent.setup();
    vi.stubGlobal('fetch', mockShellFetch());
    Object.defineProperty(window, 'documentPictureInPicture', {
      configurable: true,
      value: {
        requestWindow: vi.fn(async () => {
          throw new DOMException('Not allowed', 'NotAllowedError');
        }),
        window: null,
      },
    });

    playTrack(TRACK);
    renderWithProviders(<AppRoutes />, { route: '/library' });
    await screen.findByRole('heading', { name: 'Library' });

    await user.click(
      within(screen.getByRole('contentinfo', { name: 'Player' })).getByRole('button', {
        name: 'Open mini player',
      }),
    );
    expect(await screen.findByRole('region', { name: 'Mini player' })).toBeInTheDocument();
  });
});

describe('Tauri mini window bridge', () => {
  it('toggles the native mini window, syncs playback state, and applies mini commands', async () => {
    const { fake, invoke, emit, listeners } = createFakeTauri();
    Object.defineProperty(window, '__TAURI__', { configurable: true, value: fake });
    playTrack(TRACK);

    render(<MiniPlayerHost />);

    await waitFor(() => {
      expect(listeners.has(MINI_PLAYER_COMMAND_EVENT)).toBe(true);
      expect(listeners.has(MINI_WINDOW_VISIBILITY_EVENT)).toBe(true);
    });
    expect(invoke).toHaveBeenCalledWith('get_mini_visible');

    await act(async () => {
      requestToggleMiniPlayer();
    });
    await waitFor(() => {
      expect(invoke).toHaveBeenCalledWith('toggle_mini_window');
      expect(usePlayerStore.getState().isMini).toBe(true);
    });

    await waitFor(() => {
      expect(emit).toHaveBeenCalledWith(
        MINI_PLAYER_STATE_EVENT,
        expect.objectContaining({
          track: expect.objectContaining({ id: TRACK.id }),
          isPlaying: true,
        }),
      );
    });

    act(() => {
      emitTauriEvent(listeners, MINI_WINDOW_VISIBILITY_EVENT, false);
    });
    expect(usePlayerStore.getState().isMini).toBe(false);

    act(() => {
      emitTauriEvent(listeners, MINI_PLAYER_COMMAND_EVENT, { type: 'seek', time: 55 });
    });
    expect(usePlayerStore.getState().currentTime).toBe(55);

    act(() => {
      emitTauriEvent(listeners, MINI_PLAYER_COMMAND_EVENT, { type: 'toggle' });
    });
    expect(usePlayerStore.getState().isPlaying).toBe(false);

    act(() => {
      emitTauriEvent(listeners, MINI_PLAYER_COMMAND_EVENT, { type: 'stop' });
    });
    expect(usePlayerStore.getState().track).toBeNull();
    await waitFor(() => {
      expect(invoke).toHaveBeenCalledWith('set_mini_visible', { visible: false });
    });
  });

  it('renders the /mini route as a remote control without a second audio element', async () => {
    const { fake, emit, listeners } = createFakeTauri();
    Object.defineProperty(window, '__TAURI__', { configurable: true, value: fake });

    render(<MiniPlayerPage />);

    await waitFor(() => {
      expect(emit).toHaveBeenCalledWith(MINI_PLAYER_COMMAND_EVENT, {
        type: 'request-state',
      });
      expect(listeners.has(MINI_PLAYER_STATE_EVENT)).toBe(true);
    });
    expect(document.querySelector('audio')).toBeNull();

    act(() => {
      emitTauriEvent(listeners, MINI_PLAYER_STATE_EVENT, {
        track: TRACK,
        queueLength: 2,
        currentIndex: 0,
        isPlaying: true,
        currentTime: 42,
        duration: 215,
        buffered: 100,
        volume: 0.8,
        muted: false,
        repeat: 'off',
        shuffle: false,
        queueKind: 'playlist',
        error: null,
      });
    });

    expect(screen.getByRole('region', { name: 'Mini player' })).toBeInTheDocument();
    expect(screen.getByText('Midnight Signal')).toBeInTheDocument();
    expect(screen.getByText('1 / 2')).toBeInTheDocument();

    const handle = screen.getByTestId('mini-player-drag-handle');
    expect(handle).toHaveAttribute('data-tauri-drag-region', 'deep');
    const pause = screen.getByRole('button', { name: 'Pause' });
    expect(pause).not.toHaveAttribute('data-tauri-drag-region');
    await act(async () => {
      fireEvent.click(pause);
    });
    expect(emit).toHaveBeenCalledWith(MINI_PLAYER_COMMAND_EVENT, { type: 'toggle' });
  });
});
