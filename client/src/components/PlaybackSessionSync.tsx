import { useEffect } from 'react';
import { playerApi, type PlaybackSessionSnapshot } from '../api/player';
import {
  currentPlaybackSnapshot,
  persistLocalPlaybackPosition,
  readStoredPlaybackPosition,
  usePlayerStore,
} from '../lib/player';

const IMMEDIATE_SAVE_DELAY_MS = 250;
const PERIODIC_SAVE_INTERVAL_MS = 4000;

function snapshotKey(snapshot: PlaybackSessionSnapshot): string {
  return [
    snapshot.track.id,
    snapshot.queue.map((track) => track.id).join(','),
    snapshot.queueKind,
    snapshot.volume,
    snapshot.muted,
    snapshot.repeat,
    snapshot.shuffle,
    Math.round(snapshot.currentTime),
  ].join('|');
}

/**
 * Keeps the active playback session in sync with the server so the mini player
 * can be restored paused at the last position on refresh, new tabs, browsers,
 * or devices. Explicitly stopping playback clears the saved session.
 */
export function PlaybackSessionSync() {
  useEffect(() => {
    let cancelled = false;
    const controller = new AbortController();
    const initialState = usePlayerStore.getState();
    const initialTrackId = initialState.track?.id ?? null;
    const initialPlayToken = initialState.playToken;
    let ready = false;
    let saveTimer: ReturnType<typeof setTimeout> | null = null;
    let lastSaveAt = 0;
    let lastSavedKey = '';
    let restoredFromServer = false;

    function clearPendingTimer(): void {
      if (saveTimer !== null) {
        clearTimeout(saveTimer);
        saveTimer = null;
      }
    }

    function saveNow(keepalive = false): void {
      if (!ready) return;
      const snapshot = currentPlaybackSnapshot(usePlayerStore.getState());
      if (!snapshot) return;
      const key = snapshotKey(snapshot);
      if (!keepalive && key === lastSavedKey) return;
      lastSavedKey = key;
      lastSaveAt = Date.now();
      void playerApi.saveSession(snapshot, keepalive ? { keepalive: true } : {}).catch(() => {});
    }

    function scheduleSave(immediate: boolean): void {
      if (!ready) return;
      if (immediate) {
        clearPendingTimer();
        saveTimer = setTimeout(() => {
          saveTimer = null;
          saveNow();
        }, IMMEDIATE_SAVE_DELAY_MS);
        return;
      }
      if (saveTimer !== null) return;
      const elapsed = Date.now() - lastSaveAt;
      const delay = Math.max(
        IMMEDIATE_SAVE_DELAY_MS,
        PERIODIC_SAVE_INTERVAL_MS - elapsed,
      );
      saveTimer = setTimeout(() => {
        saveTimer = null;
        saveNow();
      }, delay);
    }

    function flush(keepalive: boolean): void {
      clearPendingTimer();
      const snapshot = currentPlaybackSnapshot(usePlayerStore.getState());
      if (snapshot) {
        persistLocalPlaybackPosition(snapshot.currentTime, snapshot.duration, true);
      }
      saveNow(keepalive);
    }

    const unsubscribe = usePlayerStore.subscribe((state, previous) => {
      if (previous.track && !state.track) {
        clearPendingTimer();
        lastSavedKey = '';
        void playerApi.clearSession().catch(() => {});
        return;
      }
      if (!state.track) return;

      const structuralChange =
        state.track !== previous.track ||
        state.queue !== previous.queue ||
        state.queueKind !== previous.queueKind ||
        state.volume !== previous.volume ||
        state.muted !== previous.muted ||
        state.repeat !== previous.repeat ||
        state.shuffle !== previous.shuffle ||
        state.isPlaying !== previous.isPlaying ||
        state.seekNonce !== previous.seekNonce;
      const timeChanged = state.currentTime !== previous.currentTime;

      if (!structuralChange && !timeChanged) return;
      scheduleSave(structuralChange);
    });

    const handleVisibilityChange = (): void => {
      if (document.visibilityState === 'hidden') flush(true);
    };
    const handlePageHide = (): void => flush(true);

    window.addEventListener('pagehide', handlePageHide);
    document.addEventListener('visibilitychange', handleVisibilityChange);

    void playerApi
      .getSession(controller.signal)
      .then(({ session }) => {
        if (cancelled || !session) return;
        const state = usePlayerStore.getState();
        if ((state.track?.id ?? null) !== initialTrackId || state.playToken !== initialPlayToken) {
          return;
        }
        const localUpdatedAt = readStoredPlaybackPosition()?.updatedAt ?? 0;
        const serverUpdatedAt = Date.parse(session.updatedAt);
        const localIsNewer =
          Boolean(state.track) &&
          localUpdatedAt > 0 &&
          Number.isFinite(serverUpdatedAt) &&
          localUpdatedAt >= serverUpdatedAt;
        if (localIsNewer) return;
        usePlayerStore.getState().restoreSession(session);
        restoredFromServer = true;
      })
      .catch(() => undefined)
      .finally(() => {
        if (cancelled) return;
        ready = true;
        const snapshot = currentPlaybackSnapshot(usePlayerStore.getState());
        if (!snapshot) return;
        if (restoredFromServer) {
          lastSavedKey = snapshotKey(snapshot);
          lastSaveAt = Date.now();
          return;
        }
        scheduleSave(true);
      });

    return () => {
      cancelled = true;
      controller.abort();
      clearPendingTimer();
      unsubscribe();
      window.removeEventListener('pagehide', handlePageHide);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, []);

  return null;
}
