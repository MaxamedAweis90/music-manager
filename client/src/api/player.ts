import { apiRequest } from './http';

export type PlaybackQueueKind = 'tracks' | 'playlist';
export type PlaybackRepeatMode = 'off' | 'all' | 'one';

export interface PlaybackTrackSnapshot {
  id: string;
  title: string;
  artist: string;
  album?: string;
  coverUrl?: string;
  durationSec?: number;
  lyrics?: string;
}

export interface PlaybackSessionSnapshot {
  track: PlaybackTrackSnapshot;
  queue: PlaybackTrackSnapshot[];
  queueKind: PlaybackQueueKind;
  currentTime: number;
  duration: number;
  volume: number;
  muted: boolean;
  repeat: PlaybackRepeatMode;
  shuffle: boolean;
}

export interface PlaybackSessionDTO extends PlaybackSessionSnapshot {
  updatedAt: string;
}

export interface PlaybackSessionResponse {
  session: PlaybackSessionDTO | null;
}

export const playerApi = {
  getSession(signal?: AbortSignal): Promise<PlaybackSessionResponse> {
    return apiRequest<PlaybackSessionResponse>('/player/session', { signal });
  },

  saveSession(
    snapshot: PlaybackSessionSnapshot,
    options: { keepalive?: boolean } = {},
  ): Promise<PlaybackSessionResponse> {
    return apiRequest<PlaybackSessionResponse>('/player/session', {
      method: 'PUT',
      body: snapshot,
      ...(options.keepalive ? { keepalive: true } : {}),
    });
  },

  clearSession(options: { keepalive?: boolean } = {}): Promise<{ success: boolean }> {
    return apiRequest<{ success: boolean }>('/player/session', {
      method: 'DELETE',
      ...(options.keepalive ? { keepalive: true } : {}),
    });
  },
};
