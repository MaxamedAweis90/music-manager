import { useEffect, useRef } from 'react';
import { notifyUnauthenticated } from '../api/http';
import { tracksApi } from '../api/tracks';
import { usePlayerStore } from '../lib/player';
import { useMediaSession } from '../hooks/useMediaSession';

function readBuffered(audio: HTMLAudioElement): number {
  try {
    if (audio.buffered.length === 0) return 0;
    return audio.buffered.end(audio.buffered.length - 1);
  } catch {
    return 0;
  }
}

function isQuietError(error: unknown): boolean {
  return error instanceof DOMException && (error.name === 'AbortError' || error.name === 'NotAllowedError');
}

function safePlay(audio: HTMLAudioElement): void {
  try {
    const promise = audio.play();
    if (promise && typeof promise.catch === 'function') {
      promise.catch((error: unknown) => {
        if (isQuietError(error)) return;
        usePlayerStore.getState().setError('Playback could not start.');
      });
    }
  } catch (error) {
    if (!isQuietError(error)) {
      usePlayerStore.getState().setError('Playback could not start.');
    }
  }
}

async function inspectStreamStatus(trackId: string): Promise<number> {
  try {
    const response = await fetch(tracksApi.streamUrl(trackId), {
      method: 'HEAD',
      credentials: 'include',
      headers: { Range: 'bytes=0-0' },
    });
    return response.status;
  } catch {
    return 0;
  }
}

export function AudioController() {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const trackId = usePlayerStore((state) => state.track?.id ?? null);
  const track = usePlayerStore((state) => state.track);
  useMediaSession(track);
  const isPlaying = usePlayerStore((state) => state.isPlaying);
  const volume = usePlayerStore((state) => state.volume);
  const muted = usePlayerStore((state) => state.muted);
  const seekNonce = usePlayerStore((state) => state.seekNonce);
  const playToken = usePlayerStore((state) => state.playToken);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    if (!trackId) {
      audio.pause();
      audio.removeAttribute('src');
      audio.load();
      return;
    }
    const src = tracksApi.streamUrl(trackId);
    if (audio.dataset.trackId !== trackId) {
      audio.pause();
      audio.dataset.trackId = trackId;
      audio.src = src;
      audio.load();
      const state = usePlayerStore.getState();
      if (state.currentTime > 0) {
        try {
          audio.currentTime = state.currentTime;
        } catch {
          // The media may not support seeking before metadata is loaded.
        }
      }
    }
  }, [trackId]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio) return;
    audio.volume = volume;
    audio.muted = muted;
  }, [volume, muted]);

  useEffect(() => {
    if (seekNonce === 0) return;
    const audio = audioRef.current;
    if (!audio || !audio.src) return;
    const target = usePlayerStore.getState().currentTime;
    if (!Number.isFinite(target)) return;
    if (Math.abs(audio.currentTime - target) > 0.05) {
      try {
        audio.currentTime = target;
      } catch {
        // Ignore seek attempts before the media is seekable.
      }
    }
  }, [seekNonce]);

  useEffect(() => {
    const audio = audioRef.current;
    if (!audio || !trackId) return;
    if (isPlaying) {
      safePlay(audio);
    } else {
      audio.pause();
    }
  }, [trackId, isPlaying, playToken]);

  return (
    <audio
      ref={audioRef}
      aria-hidden="true"
      data-testid="audio-controller"
      className="hidden"
      onTimeUpdate={() => {
        const audio = audioRef.current;
        if (!audio) return;
        usePlayerStore.getState().setCurrentTime(audio.currentTime);
        usePlayerStore.getState().setBuffered(readBuffered(audio));
      }}
      onLoadedMetadata={() => {
        const audio = audioRef.current;
        if (!audio || !Number.isFinite(audio.duration)) return;
        usePlayerStore.getState().setDuration(audio.duration);
        const state = usePlayerStore.getState();
        if (state.currentTime > 0 && audio.currentTime !== state.currentTime) {
          try {
            audio.currentTime = state.currentTime;
          } catch {
            // Ignore.
          }
        }
      }}
      onDurationChange={() => {
        const audio = audioRef.current;
        if (!audio || !Number.isFinite(audio.duration)) return;
        usePlayerStore.getState().setDuration(audio.duration);
      }}
      onProgress={() => {
        const audio = audioRef.current;
        if (!audio) return;
        usePlayerStore.getState().setBuffered(readBuffered(audio));
      }}
      onEnded={() => {
        usePlayerStore.getState().next({ auto: true });
      }}
      onError={() => {
        const track = usePlayerStore.getState().track;
        if (!track) return;
        void (async () => {
          const status = await inspectStreamStatus(track.id);
          if (usePlayerStore.getState().track?.id !== track.id) return;
          if (status === 401) {
            notifyUnauthenticated();
            usePlayerStore.getState().setError('Your session expired. Please sign in again.');
            return;
          }
          if (status === 404) {
            usePlayerStore.getState().setError('Audio file not found for this track.');
            return;
          }
          usePlayerStore.getState().setError(
            status > 0 ? 'The audio could not be loaded.' : 'The audio could not be loaded.',
          );
        })();
      }}
    />
  );
}
