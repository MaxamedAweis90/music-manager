import type { PlayerState, PlayerTrack, QueueKind, RepeatMode } from './player';

export interface TauriGlobal {
  core: {
    invoke: <T = unknown>(command: string, args?: Record<string, unknown>) => Promise<T>;
  };
  event: {
    emit: (event: string, payload?: unknown) => Promise<void>;
    listen: <T = unknown>(
      event: string,
      handler: (event: { payload: T }) => void,
    ) => Promise<() => void>;
  };
}

export interface MiniPlayerSnapshot {
  track: PlayerTrack | null;
  queueLength: number;
  currentIndex: number;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  buffered: number;
  volume: number;
  muted: boolean;
  repeat: RepeatMode;
  shuffle: boolean;
  queueKind: QueueKind;
  error: string | null;
}

export type MiniPlayerCommand =
  | { type: 'request-state' }
  | { type: 'toggle' }
  | { type: 'play' }
  | { type: 'pause' }
  | { type: 'next' }
  | { type: 'previous' }
  | { type: 'stop' }
  | { type: 'seek'; time: number }
  | { type: 'set-volume'; volume: number }
  | { type: 'set-muted'; muted: boolean }
  | { type: 'cycle-mode' };

export const MINI_PLAYER_STATE_EVENT = 'ugaaswave:player-state';
export const MINI_PLAYER_COMMAND_EVENT = 'ugaaswave:mini-command';
export const MINI_WINDOW_VISIBILITY_EVENT = 'mini-visibility';
export const MINI_CARD_POSITION_STORAGE_KEY = 'ugaaswave:mini-card-position';

export const EMPTY_MINI_PLAYER_SNAPSHOT: MiniPlayerSnapshot = {
  track: null,
  queueLength: 0,
  currentIndex: -1,
  isPlaying: false,
  currentTime: 0,
  duration: 0,
  buffered: 0,
  volume: 0.8,
  muted: false,
  repeat: 'off',
  shuffle: false,
  queueKind: 'tracks',
  error: null,
};

export interface DocumentPiPWindow extends Window {
  document: Document;
  close: () => void;
}

export interface DocumentPictureInPictureApi {
  window: DocumentPiPWindow | null;
  requestWindow: (options?: {
    width?: number;
    height?: number;
    disallowReturnToOpener?: boolean;
    preferInitialWindowPlacement?: boolean;
  }) => Promise<DocumentPiPWindow>;
}

export function getTauri(): TauriGlobal | null {
  if (typeof window === 'undefined') return null;
  const candidate = (window as unknown as { __TAURI__?: Partial<TauriGlobal> }).__TAURI__;
  if (
    candidate?.core &&
    typeof candidate.core.invoke === 'function' &&
    candidate.event &&
    typeof candidate.event.emit === 'function' &&
    typeof candidate.event.listen === 'function'
  ) {
    return candidate as TauriGlobal;
  }
  return null;
}

export function getDocumentPictureInPicture(): DocumentPictureInPictureApi | null {
  if (typeof window === 'undefined') return null;
  const api = (window as unknown as { documentPictureInPicture?: DocumentPictureInPictureApi })
    .documentPictureInPicture;
  if (api && typeof api.requestWindow === 'function') return api;
  return null;
}

export function toMiniPlayerSnapshot(state: PlayerState): MiniPlayerSnapshot {
  return {
    track: state.track,
    queueLength: state.queue.length,
    currentIndex: state.currentIndex,
    isPlaying: state.isPlaying,
    currentTime: state.currentTime,
    duration: state.duration > 0 ? state.duration : state.track?.durationSec ?? 0,
    buffered: state.buffered,
    volume: state.volume,
    muted: state.muted,
    repeat: state.repeat,
    shuffle: state.shuffle,
    queueKind: state.queueKind,
    error: state.error,
  };
}

type ToggleHandler = () => void;
let activeToggleHandler: ToggleHandler | null = null;

export function setMiniPlayerToggleHandler(handler: ToggleHandler): () => void {
  activeToggleHandler = handler;
  return () => {
    if (activeToggleHandler === handler) activeToggleHandler = null;
  };
}

export function requestToggleMiniPlayer(): void {
  activeToggleHandler?.();
}

export interface MiniCardPosition {
  x: number;
  y: number;
}

export function readMiniCardPosition(): MiniCardPosition | null {
  try {
    if (typeof window === 'undefined') return null;
    const raw = window.localStorage.getItem(MINI_CARD_POSITION_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<MiniCardPosition>;
    if (
      typeof parsed.x === 'number' &&
      Number.isFinite(parsed.x) &&
      typeof parsed.y === 'number' &&
      Number.isFinite(parsed.y)
    ) {
      return { x: parsed.x, y: parsed.y };
    }
  } catch {
    // Ignore storage errors.
  }
  return null;
}

export function writeMiniCardPosition(position: MiniCardPosition): void {
  try {
    if (typeof window === 'undefined') return;
    window.localStorage.setItem(MINI_CARD_POSITION_STORAGE_KEY, JSON.stringify(position));
  } catch {
    // Ignore storage errors.
  }
}
