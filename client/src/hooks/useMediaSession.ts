import { useEffect } from 'react';
import { usePlayerStore } from '../lib/player';
import type { PlayerTrack } from '../lib/player';

type ActionHandler = (details?: unknown) => void;

function getState() {
  return usePlayerStore.getState();
}

export function useMediaSession(track: PlayerTrack | null): void {
  useEffect(() => {
    if (!track || typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    const mediaSession = navigator.mediaSession;

    if (typeof MediaMetadata !== 'undefined') {
      const artwork = track.coverUrl
        ? [new URL(track.coverUrl, window.location.href)].map((url) => ({ src: url.toString() }))
        : [];
      mediaSession.metadata = new MediaMetadata({
        title: track.title,
        artist: track.artist,
        album: track.album ?? '',
        artwork,
      });
    }

    const handlers: Array<[MediaSessionAction, ActionHandler]> = [
      [
        'play',
        () => {
          const state = getState();
          if (!state.track) return;
          if (!state.isPlaying) state.play();
        },
      ],
      ['pause', () => getState().pause()],
      ['previoustrack', () => getState().previous()],
      ['nexttrack', () => getState().next()],
      [
        'seekbackward',
        () => {
          const state = getState();
          state.seek(Math.max(0, state.currentTime - 10));
        },
      ],
      [
        'seekforward',
        () => {
          const state = getState();
          state.seek(state.currentTime + 10);
        },
      ],
      [
        'seekto',
        (details?: unknown) => {
          const seekTime = (details as { seekTime?: number } | undefined)?.seekTime;
          if (typeof seekTime === 'number' && Number.isFinite(seekTime)) {
            getState().seek(seekTime);
          }
        },
      ],
      ['stop', () => getState().stop()],
    ];

    for (const [action, handler] of handlers) {
      try {
        mediaSession.setActionHandler(action, handler as MediaSessionActionHandler);
      } catch {
        // Some browsers reject unsupported action registrations.
      }
    }

    return () => {
      for (const [action] of handlers) {
        try {
          mediaSession.setActionHandler(action, null);
        } catch {
          // Ignore cleanup failures.
        }
      }
      if (typeof MediaMetadata !== 'undefined') {
        mediaSession.metadata = null;
      }
    };
  }, [track]);
}
