import { beforeEach, describe, expect, it, vi } from 'vitest';

describe('local playback resume', () => {
  beforeEach(() => {
    window.localStorage.clear();
    vi.resetModules();
  });

  it('loads the stored track paused at the saved position', async () => {
    const track = {
      id: 't1',
      title: 'Midnight Signal',
      artist: 'The Waves',
      durationSec: 215,
    };
    const second = { id: 't2', title: 'Second Wind', artist: 'New Dawn', durationSec: 184 };
    window.localStorage.setItem('ugaaswave:player:track', JSON.stringify(track));
    window.localStorage.setItem(
      'ugaaswave:player:queue',
      JSON.stringify([track, second]),
    );
    window.localStorage.setItem('ugaaswave:player:queueKind', 'playlist');
    window.localStorage.setItem(
      'ugaaswave:player:position',
      JSON.stringify({ currentTime: 42, duration: 215, updatedAt: Date.now() }),
    );

    const { usePlayerStore } = await import('../src/lib/player');
    const state = usePlayerStore.getState();
    expect(state.track?.id).toBe('t1');
    expect(state.queue.map((item) => item.id)).toEqual(['t1', 't2']);
    expect(state.queueKind).toBe('playlist');
    expect(state.isPlaying).toBe(false);
    expect(state.currentTime).toBe(42);
    expect(state.duration).toBe(215);
  });

  it('clamps a stored position to the track duration', async () => {
    const track = { id: 't1', title: 'Short', artist: 'Artist', durationSec: 30 };
    window.localStorage.setItem('ugaaswave:player:track', JSON.stringify(track));
    window.localStorage.setItem(
      'ugaaswave:player:position',
      JSON.stringify({ currentTime: 999, duration: 30, updatedAt: Date.now() }),
    );

    const { usePlayerStore } = await import('../src/lib/player');
    expect(usePlayerStore.getState().isPlaying).toBe(false);
    expect(usePlayerStore.getState().currentTime).toBe(30);
  });
});
