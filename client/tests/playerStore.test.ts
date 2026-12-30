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

  it('repeat one restarts the current track on auto-advance', () => {
    playNow(TRACK_A, { queue: [TRACK_A] });
    const repeatStore = usePlayerStore.getState();
    repeatStore.toggleRepeat();
    repeatStore.toggleRepeat();
    next({ auto: true });
    const state = usePlayerStore.getState();
    expect(state.repeat).toBe('one');
    expect(state.track?.id).toBe('a');
    expect(state.isPlaying).toBe(true);
    expect(state.currentTime).toBe(0);
  });

  it('repeat wraps around and shuffle picks a different track', () => {
    playNow(TRACK_A, { queue: [TRACK_A, TRACK_B, TRACK_C] });
    next();
    next();
    next();
    expect(usePlayerStore.getState().track?.id).toBe('c');
    const repeatStore = usePlayerStore.getState();
    repeatStore.toggleRepeat();
    next();
    expect(usePlayerStore.getState().track?.id).toBe('a');

    vi.spyOn(Math, 'random').mockReturnValue(0.9);
    usePlayerStore.getState().toggleShuffle();
    next();
    expect(usePlayerStore.getState().track?.id).toBe('c');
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
  });
});
