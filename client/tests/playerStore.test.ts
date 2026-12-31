import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  enqueue,
  next,
  playNow,
  previous,
  resetPlayerStore,
  stopTrack,
  usePlayerStore,
} from '../src/lib/player';

const TRACK_A = { id: 'a', title: 'Alpha', artist: 'Artist A' };
const TRACK_B = { id: 'b', title: 'Beta', artist: 'Artist B' };
const TRACK_C = { id: 'c', title: 'Gamma', artist: 'Artist C' };

function reset(): void {
  resetPlayerStore();
}

describe('player store', () => {
  beforeEach(reset);

  it('playNow selects the track and marks it playing', () => {
    playNow(TRACK_A, { queue: [TRACK_A, TRACK_B, TRACK_C] });
    const state = usePlayerStore.getState();
    expect(state.track?.id).toBe('a');
    expect(state.queue.map((item) => item.id)).toEqual(['a', 'b', 'c']);
    expect(state.currentIndex).toBe(0);
    expect(state.isPlaying).toBe(true);
    expect(window.localStorage.getItem('ugaaswave:player:track')).toContain('"id":"a"');
  });

  it('enqueue appends tracks without duplicating and can start the queue', () => {
    enqueue(TRACK_A);
    expect(usePlayerStore.getState().track?.id).toBe('a');
    expect(usePlayerStore.getState().queue.map((item) => item.id)).toEqual(['a']);

    enqueue(TRACK_B);
    enqueue(TRACK_B);
    expect(usePlayerStore.getState().queue.map((item) => item.id)).toEqual(['a', 'b']);
  });

  it('navigates with next and previous', () => {
    playNow(TRACK_A, { queue: [TRACK_A, TRACK_B, TRACK_C] });
    next();
    expect(usePlayerStore.getState().track?.id).toBe('b');
    next();
    expect(usePlayerStore.getState().track?.id).toBe('c');
    next();
    expect(usePlayerStore.getState().track?.id).toBe('c');

    previous();
    expect(usePlayerStore.getState().track?.id).toBe('b');
  });

  it('auto-advances stop at the end when repeat is off', () => {
    playNow(TRACK_A, { queue: [TRACK_A] });
    next({ auto: true });
    expect(usePlayerStore.getState().isPlaying).toBe(false);
  });

  it('repeat one restarts the current track on auto-advance for any queue', () => {
    playNow(TRACK_A, { queue: [TRACK_A, TRACK_B] });
    usePlayerStore.getState().toggleRepeatOne();
    next({ auto: true });
    const state = usePlayerStore.getState();
    expect(state.repeat).toBe('one');
    expect(state.track?.id).toBe('a');
    expect(state.isPlaying).toBe(true);
    expect(state.currentTime).toBe(0);
  });

  it('repeat one also restarts the current track in a playlist queue', () => {
    playNow(TRACK_A, { queue: [TRACK_A, TRACK_B], queueKind: 'playlist' });
    usePlayerStore.getState().toggleRepeatOne();
    next({ auto: true });
    expect(usePlayerStore.getState().repeat).toBe('one');
    expect(usePlayerStore.getState().track?.id).toBe('a');
  });

  it('playlist loop wraps around and random play picks a different track', () => {
    playNow(TRACK_A, { queue: [TRACK_A, TRACK_B, TRACK_C], queueKind: 'playlist' });
    next();
    next();
    next();
    expect(usePlayerStore.getState().track?.id).toBe('c');
    usePlayerStore.getState().togglePlaylistLoop();
    next();
    expect(usePlayerStore.getState().track?.id).toBe('a');

    vi.spyOn(Math, 'random').mockReturnValue(0.9);
    usePlayerStore.getState().toggleShuffle();
    next();
    expect(usePlayerStore.getState().track?.id).toBe('c');
  });

  it('limits playlist loop and random play to playlist queues', () => {
    playNow(TRACK_C, { queue: [TRACK_A, TRACK_B, TRACK_C] });
    expect(usePlayerStore.getState().queueKind).toBe('tracks');
    usePlayerStore.getState().togglePlaylistLoop();
    usePlayerStore.getState().toggleShuffle();
    usePlayerStore.getState().setRepeat('all');
    expect(usePlayerStore.getState().repeat).toBe('off');
    expect(usePlayerStore.getState().shuffle).toBe(false);
    next();
    expect(usePlayerStore.getState().track?.id).toBe('c');

    usePlayerStore.getState().cyclePlaybackMode();
    expect(usePlayerStore.getState().repeat).toBe('one');
    usePlayerStore.getState().cyclePlaybackMode();
    expect(usePlayerStore.getState().repeat).toBe('off');
  });

  it('cycles through playlist repeat-one, loop, and random modes', () => {
    playNow(TRACK_A, { queue: [TRACK_A, TRACK_B], queueKind: 'playlist' });
    usePlayerStore.getState().cyclePlaybackMode();
    expect(usePlayerStore.getState().repeat).toBe('one');
    expect(usePlayerStore.getState().shuffle).toBe(false);
    usePlayerStore.getState().cyclePlaybackMode();
    expect(usePlayerStore.getState().repeat).toBe('all');
    expect(usePlayerStore.getState().shuffle).toBe(false);
    usePlayerStore.getState().cyclePlaybackMode();
    expect(usePlayerStore.getState().repeat).toBe('off');
    expect(usePlayerStore.getState().shuffle).toBe(true);
    usePlayerStore.getState().cyclePlaybackMode();
    expect(usePlayerStore.getState().repeat).toBe('off');
    expect(usePlayerStore.getState().shuffle).toBe(false);
  });

  it('clears playlist-only modes when switching to a non-playlist queue, but keeps repeat one', () => {
    playNow(TRACK_A, { queue: [TRACK_A, TRACK_B], queueKind: 'playlist' });
    usePlayerStore.getState().togglePlaylistLoop();
    usePlayerStore.getState().toggleShuffle();
    expect(usePlayerStore.getState().repeat).toBe('all');
    expect(usePlayerStore.getState().shuffle).toBe(true);

    playNow(TRACK_A, { queue: [TRACK_A, TRACK_B] });
    expect(usePlayerStore.getState().queueKind).toBe('tracks');
    expect(usePlayerStore.getState().repeat).toBe('off');
    expect(usePlayerStore.getState().shuffle).toBe(false);

    usePlayerStore.getState().toggleRepeatOne();
    playNow(TRACK_B, { queue: [TRACK_A, TRACK_B] });
    expect(usePlayerStore.getState().repeat).toBe('one');
  });

  it('supports seek, volume, mute and seek clamping', () => {
    playNow({ ...TRACK_A, durationSec: 10 }, { queue: [TRACK_A] });
    usePlayerStore.getState().seek(15);
    expect(usePlayerStore.getState().currentTime).toBe(10);
    usePlayerStore.getState().seek(-5);
    expect(usePlayerStore.getState().currentTime).toBe(0);
    usePlayerStore.getState().setVolume(2);
    expect(usePlayerStore.getState().volume).toBe(1);
    usePlayerStore.getState().toggleMute();
    expect(usePlayerStore.getState().muted).toBe(true);
    usePlayerStore.getState().toggleMute();
    expect(usePlayerStore.getState().muted).toBe(false);
  });

  it('reorders and removes queue entries', () => {
    playNow(TRACK_A, { queue: [TRACK_A, TRACK_B, TRACK_C] });
    const store = usePlayerStore.getState();
    store.reorderQueue(2, 0);
    expect(usePlayerStore.getState().queue.map((item) => item.id)).toEqual(['c', 'a', 'b']);

    usePlayerStore.getState().removeFromQueue('b');
    expect(usePlayerStore.getState().queue.map((item) => item.id)).toEqual(['c', 'a']);
    usePlayerStore.getState().removeFromQueue('c');
    expect(usePlayerStore.getState().queue.map((item) => item.id)).toEqual(['a']);
    usePlayerStore.getState().removeFromQueue('a');
    expect(usePlayerStore.getState().track).toBeNull();
    expect(usePlayerStore.getState().queue).toEqual([]);
  });

  it('stop clears the track and queue', () => {
    playNow(TRACK_A, { queue: [TRACK_A, TRACK_B] });
    stopTrack();
    const state = usePlayerStore.getState();
    expect(state.track).toBeNull();
    expect(state.queue).toEqual([]);
    expect(window.localStorage.getItem('ugaaswave:player:track')).toBeNull();
    expect(window.localStorage.getItem('ugaaswave:player:queueKind')).toBeNull();
    expect(window.localStorage.getItem('ugaaswave:player:position')).toBeNull();
  });

  it('restores a saved session paused at its last position', () => {
    usePlayerStore.getState().restoreSession({
      track: { ...TRACK_A, durationSec: 10 },
      queue: [TRACK_A, TRACK_B],
      queueKind: 'tracks',
      currentTime: 25,
      duration: 10,
      volume: 0.4,
      muted: true,
      repeat: 'all',
      shuffle: true,
    });
    const state = usePlayerStore.getState();
    expect(state.track?.id).toBe('a');
    expect(state.queue.map((item) => item.id)).toEqual(['a', 'b']);
    expect(state.isPlaying).toBe(false);
    expect(state.currentTime).toBe(10);
    expect(state.repeat).toBe('off');
    expect(state.shuffle).toBe(false);
    expect(state.volume).toBe(0.4);
    expect(state.muted).toBe(true);

    const stored = JSON.parse(
      window.localStorage.getItem('ugaaswave:player:position') ?? '{}',
    ) as { currentTime?: number };
    expect(stored.currentTime).toBe(10);
  });
});
