import { create } from 'zustand';

export interface PlayerTrack {
  id: string;
  title: string;
  artist: string;
  album?: string;
  coverUrl?: string;
  durationSec?: number;
  lyrics?: string;
}

export type RepeatMode = 'off' | 'all' | 'one';
export type QueueKind = 'tracks' | 'playlist';

export interface PlayNowOptions {
  queue?: PlayerTrack[];
  queueKind?: QueueKind;
}

export interface PlayerState {
  track: PlayerTrack | null;
  queue: PlayerTrack[];
  queueKind: QueueKind;
  currentIndex: number;
  isPlaying: boolean;
  volume: number;
  muted: boolean;
  repeat: RepeatMode;
  shuffle: boolean;
  currentTime: number;
  duration: number;
  buffered: number;
  error: string | null;
  /** Monotonic counters used by the audio controller to react to replay/seek commands. */
  seekNonce: number;
  playToken: number;
  /** Mini player state */
  isMini: boolean;
  miniPosition: { x: number; y: number } | null;
}

export interface PlayerActions {
  playNow: (track: PlayerTrack, options?: PlayNowOptions) => void;
  enqueue: (track: PlayerTrack) => void;
  next: (options?: { auto?: boolean }) => void;
  previous: () => void;
  play: () => void;
  pause: () => void;
  togglePlayback: () => void;
  stop: () => void;
  playAt: (index: number) => void;
  setVolume: (volume: number) => void;
  setMuted: (muted: boolean) => void;
  toggleMute: () => void;
  seek: (time: number) => void;
  setCurrentTime: (time: number) => void;
  setDuration: (duration: number) => void;
  setBuffered: (buffered: number) => void;
  setError: (error: string | null) => void;
  toggleRepeatOne: () => void;
  togglePlaylistLoop: () => void;
  toggleRepeat: () => void;
  setRepeat: (repeat: RepeatMode) => void;
  toggleShuffle: () => void;
  reorderQueue: (from: number, to: number) => void;
  removeFromQueue: (indexOrId: number | string) => void;
  clearQueue: () => void;
  /** Mini player actions */
  setMini: (isMini: boolean) => void;
  toggleMini: () => void;
  setMiniPosition: (position: { x: number; y: number } | null) => void;
}

export type PlayerStore = PlayerState & PlayerActions;

export const PLAYER_STORAGE_KEY = 'ugaaswave:player:track';
export const PLAYER_QUEUE_STORAGE_KEY = 'ugaaswave:player:queue';
export const PLAYER_QUEUE_KIND_STORAGE_KEY = 'ugaaswave:player:queueKind';

const DEFAULT_VOLUME = 0.8;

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
  if (typeof record.coverUrl === 'string' && record.coverUrl.trim()) track.coverUrl = record.coverUrl;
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

function readStoredQueueKind(): QueueKind {
  return readStorage(PLAYER_QUEUE_KIND_STORAGE_KEY) === 'playlist' ? 'playlist' : 'tracks';
}

function withTrack(queue: PlayerTrack[], track: PlayerTrack): PlayerTrack[] {
  if (!queue.some((item) => item.id === track.id)) return [track, ...queue];
  return queue.map((item) => (item.id === track.id ? track : item));
}

function defaultState(): PlayerState {
  return {
    track: null,
    queue: [],
    queueKind: 'tracks',
    currentIndex: -1,
    isPlaying: false,
    volume: DEFAULT_VOLUME,
    muted: false,
    repeat: 'off',
    shuffle: false,
    currentTime: 0,
    duration: 0,
    buffered: 0,
    error: null,
    seekNonce: 0,
    playToken: 0,
    isMini: false,
    miniPosition: null,
  };
}

function loadInitialState(): PlayerState {
  const track = readStoredTrack();
  if (!track) return defaultState();
  const storedQueue = readStoredQueue();
  const queue = storedQueue.length > 0 ? withTrack(storedQueue, track) : [track];
  return {
    ...defaultState(),
    track,
    queue,
    queueKind: readStoredQueueKind(),
    currentIndex: queue.findIndex((item) => item.id === track.id),
    isPlaying: true,
    duration: track.durationSec ?? 0,
  };
}

function persist(
  track: PlayerTrack | null,
  queue: PlayerTrack[],
  queueKind?: QueueKind,
): void {
  try {
    if (typeof window === 'undefined') return;
    if (track) {
      window.localStorage.setItem(PLAYER_STORAGE_KEY, JSON.stringify(track));
      window.localStorage.setItem(PLAYER_QUEUE_STORAGE_KEY, JSON.stringify(queue));
      if (queueKind) {
        window.localStorage.setItem(PLAYER_QUEUE_KIND_STORAGE_KEY, queueKind);
      }
    } else {
      window.localStorage.removeItem(PLAYER_STORAGE_KEY);
      window.localStorage.removeItem(PLAYER_QUEUE_STORAGE_KEY);
      window.localStorage.removeItem(PLAYER_QUEUE_KIND_STORAGE_KEY);
    }
  } catch {
    // Playback still works for this session if storage is unavailable.
  }
}

function clearStoredPlayer(): void {
  try {
    if (typeof window === 'undefined') return;
    window.localStorage.removeItem(PLAYER_STORAGE_KEY);
    window.localStorage.removeItem(PLAYER_QUEUE_STORAGE_KEY);
    window.localStorage.removeItem(PLAYER_QUEUE_KIND_STORAGE_KEY);
  } catch {
    // Ignore storage failures when stopping.
  }
}

function clamp(value: number, min: number, max: number): number {
  if (!Number.isFinite(value)) return min;
  return Math.min(max, Math.max(min, value));
}

function currentTrackDuration(state: PlayerState): number {
  if (state.duration > 0) return state.duration;
  return state.track?.durationSec ?? 0;
}

export const usePlayerStore = create<PlayerStore>()((set, get) => {
  const resolvedQueue = (
    options: PlayNowOptions,
  ): { queue: PlayerTrack[]; queueKind: QueueKind } => {
    const existing = get();
    if (!options.queue) {
      return {
        queue: existing.queue,
        queueKind: options.queueKind ?? existing.queueKind,
      };
    }
    return {
      queue: parseQueue(options.queue),
      queueKind: options.queueKind ?? 'tracks',
    };
  };

  return {
    ...loadInitialState(),

    playNow(track, options = {}) {
      const { queue: baseQueue, queueKind } = resolvedQueue(options);
      const normalizedTrack = parseTrack(track);
      if (!normalizedTrack) return;
      const queue = withTrack(baseQueue, normalizedTrack);
      const index = queue.findIndex((item) => item.id === normalizedTrack.id);
      const previousTrackId = get().track?.id ?? null;
      const sameTrack = previousTrackId === normalizedTrack.id;
      const playlistQueue = queueKind === 'playlist';
      set((state) => ({
        track: normalizedTrack,
        queue,
        queueKind,
        currentIndex: index,
        isPlaying: true,
        currentTime: 0,
        duration: normalizedTrack.durationSec ?? 0,
        buffered: sameTrack ? state.buffered : 0,
        repeat: playlistQueue || state.repeat !== 'all' ? state.repeat : 'off',
        shuffle: playlistQueue ? state.shuffle : false,
        error: null,
        seekNonce: state.seekNonce + 1,
        playToken: state.playToken + 1,
      }));
      persist(normalizedTrack, queue, queueKind);
    },

    enqueue(track) {
      const normalizedTrack = parseTrack(track);
      if (!normalizedTrack) return;
      const { queue, track: current } = get();
      const alreadyQueued = queue.some((item) => item.id === normalizedTrack.id);
      const nextQueue = alreadyQueued
        ? queue.map((item) => (item.id === normalizedTrack.id ? normalizedTrack : item))
        : [...queue, normalizedTrack];
      if (!current) {
        set({
          track: normalizedTrack,
          queue: nextQueue,
          currentIndex: nextQueue.findIndex((item) => item.id === normalizedTrack.id),
          isPlaying: false,
          currentTime: 0,
          duration: normalizedTrack.durationSec ?? 0,
          buffered: 0,
          error: null,
        });
        persist(normalizedTrack, nextQueue);
        return;
      }
      set({ queue: nextQueue });
      persist(current, nextQueue);
    },

    next(options = {}) {
      const state = get();
      const { queue, track, currentIndex, repeat, shuffle, queueKind } = state;
      if (!track || queue.length === 0) return;
      const playlistQueue = queueKind === 'playlist';

      if (options.auto && repeat === 'one') {
        set((previous) => ({
          isPlaying: true,
          currentTime: 0,
          error: null,
          seekNonce: previous.seekNonce + 1,
          playToken: previous.playToken + 1,
        }));
        return;
      }

      let nextIndex: number | null = null;
      if (playlistQueue && shuffle && queue.length > 1) {
        do {
          nextIndex = Math.floor(Math.random() * queue.length);
        } while (nextIndex === currentIndex);
      } else if (currentIndex + 1 < queue.length) {
        nextIndex = currentIndex + 1;
      } else if (playlistQueue && repeat === 'all') {
        nextIndex = 0;
      }

      if (nextIndex === null) {
        if (options.auto) {
          set({ isPlaying: false });
        }
        return;
      }

      const nextTrack = queue[nextIndex];
      if (!nextTrack) return;

      if (nextTrack.id === track.id) {
        set((previous) => ({
          track: nextTrack,
          currentIndex: nextIndex ?? previous.currentIndex,
          isPlaying: true,
          currentTime: 0,
          duration: nextTrack.durationSec ?? 0,
          buffered: 0,
          error: null,
          seekNonce: previous.seekNonce + 1,
          playToken: previous.playToken + 1,
        }));
        return;
      }

      set((previous) => ({
        track: nextTrack,
        currentIndex: nextIndex ?? previous.currentIndex,
        isPlaying: true,
        currentTime: 0,
        duration: nextTrack.durationSec ?? 0,
        buffered: 0,
        error: null,
        seekNonce: previous.seekNonce + 1,
        playToken: previous.playToken + 1,
      }));
      persist(nextTrack, queue);
    },

    previous() {
      const state = get();
      const { queue, track, currentIndex, repeat, queueKind } = state;
      if (!track || queue.length === 0) return;
      if (state.currentTime > 3) {
        get().seek(0);
        return;
      }

      let previousIndex: number | null = null;
      if (currentIndex > 0) {
        previousIndex = currentIndex - 1;
      } else if (queueKind === 'playlist' && repeat === 'all') {
        previousIndex = queue.length - 1;
      }
      if (previousIndex === null) return;
      const previousTrack = queue[previousIndex];
      if (!previousTrack) return;

      if (previousTrack.id === track.id) {
        set((previousState) => ({
          isPlaying: true,
          currentTime: 0,
          buffered: 0,
          error: null,
          seekNonce: previousState.seekNonce + 1,
          playToken: previousState.playToken + 1,
        }));
        return;
      }

      set((previousState) => ({
        track: previousTrack,
        currentIndex: previousIndex ?? previousState.currentIndex,
        isPlaying: true,
        currentTime: 0,
        duration: previousTrack.durationSec ?? 0,
        buffered: 0,
        error: null,
        seekNonce: previousState.seekNonce + 1,
        playToken: previousState.playToken + 1,
      }));
      persist(previousTrack, queue);
    },

    play() {
      const state = get();
      if (!state.track) return;
      const total = currentTrackDuration(state);
      const atEnd = total > 0 && state.currentTime >= total - 0.05;
      set((previous) => ({
        isPlaying: true,
        error: null,
        ...(atEnd
          ? {
              currentTime: 0,
              seekNonce: previous.seekNonce + 1,
              playToken: previous.playToken + 1,
            }
          : {}),
      }));
    },

    pause() {
      if (!get().track) return;
      set({ isPlaying: false });
    },

    togglePlayback() {
      const state = get();
      if (!state.track) return;
      if (state.isPlaying) state.pause();
      else state.play();
    },

    stop() {
      set({ ...defaultState(), volume: get().volume, muted: get().muted, repeat: get().repeat, shuffle: get().shuffle });
      clearStoredPlayer();
    },

    playAt(index) {
      const { queue, currentIndex } = get();
      const nextTrack = queue[index];
      if (!nextTrack) return;
      const same = index === currentIndex && get().track?.id === nextTrack.id;
      set((previous) => ({
        track: nextTrack,
        currentIndex: index,
        isPlaying: true,
        currentTime: 0,
        duration: nextTrack.durationSec ?? 0,
        buffered: same ? previous.buffered : 0,
        error: null,
        seekNonce: previous.seekNonce + 1,
        playToken: previous.playToken + 1,
      }));
      persist(nextTrack, queue);
    },

    setVolume(volume) {
      set({ volume: clamp(volume, 0, 1) });
    },

    setMuted(muted) {
      set({ muted });
    },

    toggleMute() {
      set((state) => ({ muted: !state.muted }));
    },

    seek(time) {
      const state = get();
      if (!state.track) return;
      const total = currentTrackDuration(state);
      const target = total > 0 ? clamp(time, 0, total) : Math.max(0, Number.isFinite(time) ? time : 0);
      set((previous) => ({
        currentTime: target,
        error: null,
        seekNonce: previous.seekNonce + 1,
      }));
    },

    setCurrentTime(time) {
      if (!Number.isFinite(time) || time < 0) return;
      const state = get();
      const total = currentTrackDuration(state);
      const next = total > 0 ? clamp(time, 0, total) : time;
      if (Math.abs(state.currentTime - next) < 0.01) return;
      set({ currentTime: next });
    },

    setDuration(duration) {
      if (!Number.isFinite(duration) || duration <= 0) return;
      if (Math.abs(get().duration - duration) < 0.01) return;
      set({ duration });
    },

    setBuffered(buffered) {
      if (!Number.isFinite(buffered) || buffered < 0) return;
      const state = get();
      const total = currentTrackDuration(state);
      const next = total > 0 ? clamp(buffered, 0, total) : buffered;
      if (Math.abs(state.buffered - next) < 0.05) return;
      set({ buffered: next });
    },

    setError(error) {
      if (get().error === error) return;
      set({ error });
    },

    toggleRepeatOne() {
      set((state) => ({ repeat: state.repeat === 'one' ? 'off' : 'one' }));
    },

    togglePlaylistLoop() {
      if (get().queueKind !== 'playlist') return;
      set((state) => ({ repeat: state.repeat === 'all' ? 'off' : 'all' }));
    },

    toggleRepeat() {
      const state = get();
      if (state.queueKind !== 'playlist') {
        set({ repeat: state.repeat === 'one' ? 'off' : 'one' });
        return;
      }
      const order: RepeatMode[] = ['off', 'all', 'one'];
      const index = order.indexOf(state.repeat);
      const nextMode = order[(index + 1) % order.length] ?? 'off';
      set({ repeat: nextMode });
    },

    setRepeat(repeat) {
      if (repeat === 'all' && get().queueKind !== 'playlist') return;
      set({ repeat });
    },

    toggleShuffle() {
      if (get().queueKind !== 'playlist') return;
      set((state) => ({ shuffle: !state.shuffle }));
    },

    reorderQueue(from, to) {
      const { queue, track, currentIndex } = get();
      if (from < 0 || from >= queue.length || to < 0 || to >= queue.length || from === to) {
        return;
      }
      const nextQueue = [...queue];
      const [moved] = nextQueue.splice(from, 1);
      if (!moved) return;
      nextQueue.splice(to, 0, moved);
      const currentTrackId = track?.id ?? null;
      const nextIndex = currentTrackId
        ? nextQueue.findIndex((item) => item.id === currentTrackId)
        : currentIndex;
      set({ queue: nextQueue, currentIndex: nextIndex });
      if (track) persist(track, nextQueue);
    },

    removeFromQueue(indexOrId) {
      const { queue, track, currentIndex, isPlaying } = get();
      const index =
        typeof indexOrId === 'number'
          ? indexOrId
          : queue.findIndex((item) => item.id === indexOrId);
      if (index < 0 || index >= queue.length) return;
      const nextQueue = queue.filter((_, entryIndex) => entryIndex !== index);
      if (nextQueue.length === 0 || !track) {
        get().stop();
        return;
      }
      if (index < currentIndex) {
        set({ queue: nextQueue, currentIndex: currentIndex - 1 });
        persist(track, nextQueue);
        return;
      }
      if (index > currentIndex) {
        set({ queue: nextQueue });
        persist(track, nextQueue);
        return;
      }
      const nextIndex = Math.min(index, nextQueue.length - 1);
      const nextTrack = nextQueue[nextIndex];
      if (!nextTrack) {
        get().stop();
        return;
      }
      set((previous) => ({
        queue: nextQueue,
        currentIndex: nextIndex,
        track: nextTrack,
        isPlaying,
        currentTime: 0,
        duration: nextTrack.durationSec ?? 0,
        buffered: 0,
        error: null,
        seekNonce: previous.seekNonce + 1,
        playToken: isPlaying ? previous.playToken + 1 : previous.playToken,
      }));
      persist(nextTrack, nextQueue);
    },

    clearQueue() {
      get().stop();
    },

    setMini(isMini) {
      set({ isMini });
      try {
        if (typeof window !== 'undefined') {
          window.localStorage.setItem('ugaaswave:player:mini', JSON.stringify({ isMini }));
        }
      } catch {
        // Ignore localStorage errors
      }
    },

    toggleMini() {
      const next = !get().isMini;
      set({ isMini: next });
      try {
        if (typeof window !== 'undefined') {
          window.localStorage.setItem('ugaaswave:player:mini', JSON.stringify({ isMini: next }));
        }
      } catch {
        // Ignore localStorage errors
      }
    },

    setMiniPosition(position) {
      set({ miniPosition: position });
      try {
        if (typeof window !== 'undefined') {
          window.localStorage.setItem('ugaaswave:player:mini', JSON.stringify({
            isMini: get().isMini,
            position,
          }));
        }
      } catch {
        // Ignore localStorage errors
      }
    },
  };
});

/** Resets all playback state and storage, mainly for tests. */
export function resetPlayerStore(): void {
  clearStoredPlayer();
  usePlayerStore.setState(defaultState());
}

export function playTrack(
  track: PlayerTrack,
  options: PlayNowOptions = {},
): void {
  usePlayerStore.getState().playNow(track, options);
}

export function playNow(
  track: PlayerTrack,
  options: PlayNowOptions = {},
): void {
  usePlayerStore.getState().playNow(track, options);
}

export function enqueue(track: PlayerTrack): void {
  usePlayerStore.getState().enqueue(track);
}

export function playNext(options: { auto?: boolean } = {}): void {
  usePlayerStore.getState().next(options);
}

export function next(options: { auto?: boolean } = {}): void {
  usePlayerStore.getState().next(options);
}

export function playPrevious(): void {
  usePlayerStore.getState().previous();
}

export function previous(): void {
  usePlayerStore.getState().previous();
}

export function stopTrack(): void {
  usePlayerStore.getState().stop();
}

export function togglePlayback(): void {
  usePlayerStore.getState().togglePlayback();
}

export function usePlayerState(): PlayerStore {
  return usePlayerStore();
}

export function usePlayerTrack(): PlayerTrack | null {
  return usePlayerStore((state) => state.track);
}
