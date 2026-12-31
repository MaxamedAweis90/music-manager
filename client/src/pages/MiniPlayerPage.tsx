import { useCallback, useEffect, useRef, useState } from 'react';
import { usePlayerStore } from '../lib/player';
import { useToasts } from '../components/ToastProvider';
import { cx } from '../lib/cx';
import {
  CloseIcon,
  MinimizeIcon,
  NextIcon,
  PauseIcon,
  PlayIcon,
  PreviousIcon,
  VolumeHighIcon,
  VolumeMuteIcon,
} from '../components/icons';
import { Alert, Button } from '../components/ui';
import { formatTime } from '../lib/format';

declare global {
  interface Window {
    __TAURI__?: {
      emit: (event: string, payload?: unknown) => void;
      event: {
        listen: (event: string, handler: (event: { payload: unknown }) => void) => Promise<() => void>;
      };
    };
  }
}

const TAURI_AVAILABLE = typeof window !== 'undefined' && '__TAURI__' in window;

function MiniCover({ src, isPlaying, size = 200 }: { src: string; isPlaying: boolean; size?: number }) {
  return (
    <div
      className={cx(
        'relative rounded-2xl overflow-hidden shadow-[0_0_40px_rgba(255,92,130,0.4)]',
        'transition-transform duration-300',
        isPlaying ? 'animate-spin-slow' : ''
      )}
      style={{ width: size, height: size }}
    >
      <img
        src={src}
        alt=""
        className="w-full h-full object-cover"
        loading="lazy"
      />
      <div
        className="absolute inset-0 bg-gradient-to-t from-black/60 via-black/10 to-transparent pointer-events-none"
      />
    </div>
  );
}

function MiniControls({
  isPlaying,
  onPlayPause,
  onPrevious,
  onNext,
  onMuteToggle,
  volume,
  onVolumeChange,
}: {
  isPlaying: boolean;
  onPlayPause: () => void;
  onPrevious: () => void;
  onNext: () => void;
  onMuteToggle: () => void;
  volume: number;
  onVolumeChange: (v: number) => void;
}) {
  return (
    <div className="flex flex-col items-center gap-4">
      <div className="flex items-center gap-3">
        <Button
          variant="ghost"
          size="sm"
          onClick={onPrevious}
          aria-label="Previous"
        >
          <PreviousIcon className="h-5 w-5" />
        </Button>
        <Button
          variant="primary"
          size="md"
          onClick={onPlayPause}
          aria-label={isPlaying ? 'Pause' : 'Play'}
          className="min-h-12 min-w-12 rounded-full"
        >
          {isPlaying ? <PauseIcon className="h-6 w-6" /> : <PlayIcon className="h-6 w-6 ml-0.5" />}
        </Button>
        <Button
          variant="ghost"
          size="sm"
          onClick={onNext}
          aria-label="Next"
        >
          <NextIcon className="h-5 w-5" />
        </Button>
      </div>
      <div className="flex items-center gap-2 w-full max-w-xs">
        <Button
          variant="ghost"
          size="sm"
          onClick={onMuteToggle}
          aria-label={volume === 0 ? 'Unmute' : 'Mute'}
        >
          {volume === 0 ? <VolumeMuteIcon className="h-5 w-5" /> : <VolumeHighIcon className="h-5 w-5" />}
        </Button>
        <input
          type="range"
          min={0}
          max={100}
          value={Math.round(volume * 100)}
          onChange={(e) => onVolumeChange(Number(e.target.value) / 100)}
          className="flex-1 h-2 appearance-none bg-white/10 rounded-full accent-ember"
          aria-label="Volume"
        />
      </div>
    </div>
  );
}

function MiniProgress({
  currentTime,
  duration,
  onSeek,
}: {
  currentTime: number;
  duration: number;
  onSeek: (time: number) => void;
}) {
  const progress = duration > 0 ? (currentTime / duration) * 100 : 0;
  const handleMouseDown = (e: React.MouseEvent<HTMLDivElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    const percent = Math.max(0, Math.min(1, (e.clientX - rect.left) / rect.width));
    onSeek(percent * duration);
  };
  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const step = duration / 100;
    if (e.key === 'ArrowLeft') onSeek(Math.max(0, currentTime - step * 5));
    if (e.key === 'ArrowRight') onSeek(Math.min(duration, currentTime + step * 5));
  };

  return (
    <div
      className="w-full max-w-xs"
      role="slider"
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(progress)}
      aria-label="Seek"
      tabIndex={0}
      onMouseDown={handleMouseDown}
      onKeyDown={handleKeyDown}
    >
      <div className="flex items-center justify-between gap-2 text-[0.65rem] text-muted">
        <span>{formatTime(currentTime)}</span>
        <span>{formatTime(duration)}</span>
      </div>
      <div
        className="mt-1 h-1.5 rounded-full bg-white/10 relative cursor-pointer"
        onMouseDown={handleMouseDown}
      >
        <div
          className="h-full rounded-full bg-gradient-to-r from-ember via-rose to-crimson transition-all duration-75"
          style={{ width: `${Math.max(0, Math.min(100, progress))}%` }}
        />
        <div
          className="absolute top-1/2 -translate-y-1/2 w-3 h-3 rounded-full bg-white shadow-lg opacity-0 hover:opacity-100 transition-opacity pointer-events-none"
          style={{ left: `${Math.max(0, Math.min(100, progress))}%` }}
        />
      </div>
    </div>
  );
}

export default function MiniPlayerPage() {
  const { pushToast } = useToasts();
  const [
    currentTrack,
    isPlaying,
    queue,
    currentIndex,
    volume,
    setVolume,
    pause,
    next,
    previous,
    seek,
    toggleMute,
    togglePlayback,
  ] = usePlayerStore((state) => [
    state.track,
    state.isPlaying,
    state.queue,
    state.currentIndex,
    state.volume,
    state.setVolume,
    state.pause,
    state.next,
    state.previous,
    state.seek,
    state.toggleMute,
    state.togglePlayback,
  ]);

  const [duration, setDuration] = useState(0);
  const [currentTime, setCurrentTime] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const progressRef = useRef(currentTime);

  // Keep progressRef in sync
  useEffect(() => {
    progressRef.current = currentTime;
  }, [currentTime]);

  // Sync with main window via Tauri events
  useEffect(() => {
    if (!TAURI_AVAILABLE) return;
    let unlisten: (() => void) | undefined;
    window.__TAURI__?.event?.listen('playback-state', (event: { payload: unknown }) => {
      const payload = event.payload as {
        currentTrack: typeof currentTrack;
        isPlaying: boolean;
        currentIndex: number;
        volume: number;
      };
      if (payload.currentTrack) {
        // Update store from main window if needed
      }
    }).then((fn) => { unlisten = fn; });
    return () => { if (unlisten) unlisten(); };
  }, []);

  // Broadcast state to main window
  const broadcastState = useCallback(() => {
    if (!TAURI_AVAILABLE) return;
    window.__TAURI__?.emit('playback-state', {
      currentTrack,
      isPlaying,
      currentIndex,
      volume,
    });
  }, [currentTrack, isPlaying, currentIndex, volume]);

  useEffect(() => {
    broadcastState();
  }, [broadcastState]);

  // Audio element management
  useEffect(() => {
    if (!currentTrack) {
      return;
    }

    const audio = new Audio();
    audioRef.current = audio;
    audio.src = `/api/v1/tracks/${currentTrack.id}/stream`;
    audio.volume = volume;
    audio.crossOrigin = 'anonymous';
    audio.preload = 'metadata';

    const onLoadedMetadata = () => {
      setDuration(audio.duration || 0);
      setError(null);
      if (isPlaying) audio.play().catch(() => {});
    };
    const onTimeUpdate = () => setCurrentTime(audio.currentTime);
    const onEnded = () => {
      if (queue.length > 0 && currentIndex < queue.length - 1) {
        next({ auto: true });
      } else {
        pause();
        setCurrentTime(0);
      }
    };
    const onError = () => {
      const msg = audio.error?.message || 'Playback failed';
      setError(msg);
      pushToast({ tone: 'error', title: 'Playback error', message: msg });
    };
    const onWaiting = () => pushToast({ tone: 'info', title: 'Buffering…', message: '' });

    audio.addEventListener('loadedmetadata', onLoadedMetadata);
    audio.addEventListener('timeupdate', onTimeUpdate);
    audio.addEventListener('ended', onEnded);
    audio.addEventListener('error', onError);
    audio.addEventListener('waiting', onWaiting);

    if (isPlaying) {
      audio.play().catch(() => pause());
    }

    return () => {
      audio.removeEventListener('loadedmetadata', onLoadedMetadata);
      audio.removeEventListener('timeupdate', onTimeUpdate);
      audio.removeEventListener('ended', onEnded);
      audio.removeEventListener('error', onError);
      audio.removeEventListener('waiting', onWaiting);
      audio.pause();
      audio.src = '';
      audioRef.current = null;
    };
  }, [currentTrack, isPlaying, queue.length, currentIndex, volume, next, pause, setCurrentTime, pushToast]);

  // Keep audio in sync with store
  useEffect(() => {
    if (audioRef.current) {
      if (isPlaying) {
        audioRef.current.play().catch(() => pause());
      } else {
        audioRef.current.pause();
      }
      audioRef.current.volume = volume;
    }
  }, [isPlaying, volume, pause]);

  const handleSeek = (time: number) => {
    if (audioRef.current) {
      audioRef.current.currentTime = time;
      setCurrentTime(time);
    }
    seek(time);
  };

  const handleVolumeChange = (v: number) => {
    setVolume(v);
    if (audioRef.current) audioRef.current.volume = v;
  };

  const handleMuteToggle = () => {
    toggleMute();
    if (audioRef.current) audioRef.current.muted = volume === 0;
  };

  const handleClose = () => {
    if (TAURI_AVAILABLE) {
      window.__TAURI__?.emit('toggle-mini');
    }
  };

  const handleMinimize = () => {
    if (TAURI_AVAILABLE) {
      window.__TAURI__?.emit('toggle-mini');
    }
  };

  if (!currentTrack) {
    return (
      <div className="flex flex-col items-center justify-center h-full w-full text-center p-8">
        <div className="w-24 h-24 rounded-full border border-white/8 bg-white/[0.03] flex items-center justify-center mx-auto mb-4">
          <PlayIcon className="h-9 w-9 text-ember/75" />
        </div>
        <p className="text-muted text-sm">No track playing</p>
        <p className="text-xs text-muted/60 mt-1">Open the main window to start playback</p>
      </div>
    );
  }

  return (
    <div
      className="flex flex-col items-center h-full w-full p-4 pb-6 gap-4"
      style={{
        WebkitAppRegion: 'drag',
      } as React.CSSProperties}
    >
      <div className="flex items-center justify-between w-full px-2" style={{ WebkitAppRegion: 'no-drag' }}>
        <div className="flex items-center gap-2">
          <span className="text-xs font-semibold text-ink">UgaasWave Mini</span>
        </div>
        <div className="flex items-center gap-1">
          <Button
            variant="ghost"
            size="sm"
            onClick={handleMinimize}
            aria-label="Minimize to trigger"
            style={{ WebkitAppRegion: 'no-drag' }}
          >
            <MinimizeIcon className="h-4 w-4" />
          </Button>
          <Button
            variant="ghost"
            size="sm"
            onClick={handleClose}
            aria-label="Close mini player"
            style={{ WebkitAppRegion: 'no-drag' }}
          >
            <CloseIcon className="h-4 w-4" />
          </Button>
        </div>
      </div>

      {error && <Alert tone="error" className="w-full max-w-xs">{error}</Alert>}

      <MiniCover
        src={currentTrack.coverUrl || `/api/v1/tracks/${currentTrack.id}/cover`}
        isPlaying={isPlaying}
        size={220}
      />

      <div className="w-full max-w-xs text-center px-2">
        <p className="font-semibold text-ink truncate">{currentTrack.title}</p>
        <p className="mt-0.5 text-xs text-muted truncate">{currentTrack.artist}</p>
        {currentTrack.album && (
          <p className="mt-0.5 text-[0.65rem] text-muted/70 truncate">{currentTrack.album}</p>
        )}
      </div>

      <MiniProgress
        currentTime={currentTime}
        duration={duration}
        onSeek={handleSeek}
      />

      <MiniControls
        isPlaying={isPlaying}
        onPlayPause={togglePlayback}
        onPrevious={previous}
        onNext={next}
        onMuteToggle={handleMuteToggle}
        volume={volume}
        onVolumeChange={handleVolumeChange}
      />

      <div className="flex items-center justify-center gap-2 text-[0.6rem] text-muted/60 mt-2" style={{ WebkitAppRegion: 'no-drag' }}>
        <span>{currentIndex + 1} / {queue.length}</span>
        <span>•</span>
        <span>Shift+M to toggle</span>
      </div>
    </div>
  );
}