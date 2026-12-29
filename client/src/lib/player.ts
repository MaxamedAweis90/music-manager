import { useSyncExternalStore } from 'react';

export interface PlayerTrack {
  id: string;
  title: string;
  artist: string;
  album?: string;
  coverUrl?: string;
  durationSec?: number;
  lyrics?: string;
}

export interface PlayerState {
  track: PlayerTrack | null;
  queue: PlayerTrack[];
  isPlaying: boolean;
}

export const PLAYER_STORAGE_KEY = 'ugaaswave:player:track';
export const PLAYER_QUEUE_STORAGE_KEY = 'ugaaswave:player:queue';

function parseTrack(value: unknown): PlayerTrack | null {
  if (typeof value !== 'object' || value === null) return null;
  const record = value as Record<string, unknown>;
  if (
    typeof record.id !== 'string' ||
    typeof record.title !== 'string' ||
    typeof record.artist !== 'string'
  ) {
    return null;
  }

  const track: PlayerTrack = {
    id: record.id,
    title: record.title,
    artist: record.artist,
  };
  if (typeof record.album === 'string' && record.album.trim()) track.album = record.album;
  if (typeof record.coverUrl === 'string' && record.coverUrl.trim()) {
    track.coverUrl = record.coverUrl;
  }
  if (typeof record.durationSec === 'number' && Number.isFinite(record.durationSec)) {
    track.durationSec = Math.max(0, record.durationSec);
  }
  if (typeof record.lyrics === 'string' && record.lyrics.trim()) track.lyrics = record.lyrics;
  return track;
}

function parseQueue(value: unknown): PlayerTrack[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  const tracks: PlayerTrack[] = [];
  for (const entry of value) {
    const track = parseTrack(entry);
    if (!track || seen.has(track.id)) continue;
    seen.add(track.id);
    tracks.push(track);
  }
  return tracks;
}

function readStorage(key: string): unknown {
  try {
    if (typeof window === 'undefined') return null;
    const raw = window.localStorage.getItem(key);
    if (!raw) return null;
    return JSON.parse(raw) as unknown;
  } catch {
    return null;
  }
}

function readStoredTrack(): PlayerTrack | null {
  return parseTrack(readStorage(PLAYER_STORAGE_KEY));
}

function readStoredQueue(): PlayerTrack[] {
  return parseQueue(readStorage(PLAYER_QUEUE_STORAGE_KEY));
}

function withTrack(queue: PlayerTrack[], track: PlayerTrack): PlayerTrack[] {
  if (!queue.some((item) => item.id === track.id)) return [track, ...queue];
  return queue.map((item) => (item.id === track.id ? track : item));
}

function loadInitialState(): PlayerState {
  const track = readStoredTrack();
  if (!track) return { track: null, queue: [], isPlaying: true };
  const storedQueue = readStoredQueue();
  return {
    track,
    queue: storedQueue.length > 0 ? withTrack(storedQueue, track) : [track],
    isPlaying: true,
  };
}

const emptyServerState: PlayerState = { track: null, queue: [], isPlaying: false };

let state: PlayerState = loadInitialState();
const listeners = new Set<() => void>();

function emit(): void {
  for (const listener of listeners) listener();
}

function writeQueue(queue: PlayerTrack[]): void {
  try {
    window.localStorage.setItem(PLAYER_QUEUE_STORAGE_KEY, JSON.stringify(queue));
  } catch {
    // Playback state still works for this session if storage is unavailable.
  }
}

function persist(next: PlayerState): void {
  try {
    if (next.track) {
      window.localStorage.setItem(PLAYER_STORAGE_KEY, JSON.stringify(next.track));
    } else {
      window.localStorage.removeItem(PLAYER_STORAGE_KEY);
    }
  } catch {
    // Ignore storage failures.
  }
  if (next.track) {
    writeQueue(next.queue);
  }
}

function setState(next: PlayerState): void {
  state = next;
  persist(next);
  emit();
}

export function playTrack(track: PlayerTrack, options: { queue?: PlayerTrack[] } = {}): void {
  const currentQueue = options.queue ? parseQueue(options.queue) : state.queue;
  setState({
    track,
    queue: withTrack(currentQueue, track),
    isPlaying: true,
  });
}

export function stopTrack(): void {
  state = { track: null, queue: [], isPlaying: false };
  try {
    window.localStorage.removeItem(PLAYER_STORAGE_KEY);
    window.localStorage.removeItem(PLAYER_QUEUE_STORAGE_KEY);
  } catch {
    // Ignore storage failures when stopping.
  }
  emit();
}

export function togglePlayback(): void {
  if (!state.track) return;
  state = { ...state, isPlaying: !state.isPlaying };
  emit();
}

function stepQueue(direction: 1 | -1): void {
  const { track, queue } = state;
  if (!track || queue.length < 2) return;
  const index = queue.findIndex((item) => item.id === track.id);
  const nextIndex = (index + direction + queue.length) % queue.length;
  const nextTrack = queue[nextIndex];
  if (!nextTrack || nextTrack.id === track.id) return;
  setState({ track: nextTrack, queue, isPlaying: true });
}

export function playNext(): void {
  stepQueue(1);
}

export function playPrevious(): void {
  stepQueue(-1);
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function usePlayerState(): PlayerState {
  return useSyncExternalStore(
    subscribe,
    () => state,
    () => emptyServerState,
  );
}

export function usePlayerTrack(): PlayerTrack | null {
  return usePlayerState().track;
}
