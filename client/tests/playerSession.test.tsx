import { render, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PlaybackSessionSync } from '../src/components/PlaybackSessionSync';
import {
  PLAYER_POSITION_STORAGE_KEY,
  playTrack,
  resetPlayerStore,
  stopTrack,
  usePlayerStore,
} from '../src/lib/player';
import { jsonResponse, parseBody } from './testUtils';

const TRACK_A = { id: 'a', title: 'Midnight Signal', artist: 'The Waves', durationSec: 215 };
const TRACK_B = { id: 'b', title: 'Second Wind', artist: 'New Dawn', durationSec: 184 };

function serverSession(overrides: Record<string, unknown> = {}) {
  return {
    track: TRACK_A,
    queue: [TRACK_A, TRACK_B],
    queueKind: 'playlist',
    currentTime: 42,
    duration: 215,
    volume: 0.5,
    muted: false,
    repeat: 'one',
    shuffle: false,
    updatedAt: new Date(Date.now() + 5_000).toISOString(),
    ...overrides,
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

beforeEach(() => {
  resetPlayerStore();
});

describe('playback session sync', () => {
  it('restores the server session paused at the saved line', async () => {
    const fetchMock = vi.fn(async (input: string, init?: RequestInit): Promise<Response> => {
      const method = init?.method ?? 'GET';
      if (input === '/api/v1/player/session' && method === 'GET') {
        return jsonResponse({ session: serverSession() });
      }
      if (input === '/api/v1/player/session' && method === 'PUT') {
        return jsonResponse({ session: serverSession({ ...parseBody(init) }) });
      }
      throw new Error(`Unexpected request: ${method} ${input}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<PlaybackSessionSync />);

    await waitFor(() => expect(usePlayerStore.getState().track?.id).toBe('a'));
    const state = usePlayerStore.getState();
    expect(state.isPlaying).toBe(false);
    expect(state.currentTime).toBe(42);
    expect(state.queue.map((item) => item.id)).toEqual(['a', 'b']);
    expect(state.queueKind).toBe('playlist');
    expect(state.repeat).toBe('one');
    expect(state.volume).toBe(0.5);

    const stored = JSON.parse(
      window.localStorage.getItem(PLAYER_POSITION_STORAGE_KEY) ?? '{}',
    ) as { currentTime?: number };
    expect(stored.currentTime).toBe(42);

    const putCalls = fetchMock.mock.calls.filter(
      ([, init]) => (init as RequestInit | undefined)?.method === 'PUT',
    );
    expect(putCalls).toHaveLength(0);
  });

  it('keeps a newer local position and syncs it to the server', async () => {
    const serverUpdatedAt = new Date(Date.now() - 10_000).toISOString();
    let savedBody: Record<string, unknown> | null = null;
    const fetchMock = vi.fn(async (input: string, init?: RequestInit): Promise<Response> => {
      const method = init?.method ?? 'GET';
      if (input === '/api/v1/player/session' && method === 'GET') {
        return jsonResponse({
          session: serverSession({
            track: TRACK_B,
            queue: [TRACK_B],
            queueKind: 'tracks',
            currentTime: 5,
            updatedAt: serverUpdatedAt,
          }),
        });
      }
      if (input === '/api/v1/player/session' && method === 'PUT') {
        savedBody = parseBody(init);
        return jsonResponse({
          session: { ...savedBody, updatedAt: new Date().toISOString() },
        });
      }
      throw new Error(`Unexpected request: ${method} ${input}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    playTrack(TRACK_A, { queue: [TRACK_A, TRACK_B] });
    usePlayerStore.getState().seek(75);
    render(<PlaybackSessionSync />);

    await waitFor(() => expect(savedBody).not.toBeNull(), { timeout: 2000 });
    expect(usePlayerStore.getState().track?.id).toBe('a');
    expect(usePlayerStore.getState().currentTime).toBe(75);
    expect(usePlayerStore.getState().isPlaying).toBe(true);
    expect(savedBody).toMatchObject({
      track: { id: 'a' },
      queueKind: 'tracks',
      currentTime: 75,
    });
  });

  it('saves playback changes and clears the server session on stop', async () => {
    let savedBody: Record<string, unknown> | null = null;
    let cleared = false;
    const fetchMock = vi.fn(async (input: string, init?: RequestInit): Promise<Response> => {
      const method = init?.method ?? 'GET';
      if (input === '/api/v1/player/session' && method === 'GET') {
        return jsonResponse({ session: null });
      }
      if (input === '/api/v1/player/session' && method === 'PUT') {
        savedBody = parseBody(init);
        return jsonResponse({
          session: { ...savedBody, updatedAt: new Date().toISOString() },
        });
      }
      if (input === '/api/v1/player/session' && method === 'DELETE') {
        cleared = true;
        return jsonResponse({ success: true });
      }
      throw new Error(`Unexpected request: ${method} ${input}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    render(<PlaybackSessionSync />);
    await waitFor(() =>
      expect(fetchMock).toHaveBeenCalledWith(
        '/api/v1/player/session',
        expect.objectContaining({ method: 'GET' }),
      ),
    );

    playTrack(TRACK_A, { queue: [TRACK_A, TRACK_B], queueKind: 'playlist' });
    await waitFor(() => expect(savedBody).not.toBeNull(), { timeout: 2000 });
    expect(savedBody).toMatchObject({
      track: { id: 'a' },
      queue: [{ id: 'a' }, { id: 'b' }],
      queueKind: 'playlist',
      currentTime: 0,
    });

    stopTrack();
    await waitFor(() => expect(cleared).toBe(true));
  });
});
