import type { HTMLAttributes } from 'react';
import { cx } from '../lib/cx';
import { formatDuration } from '../lib/format';
import type { MiniPlayerSnapshot } from '../lib/miniPlayer';
import { toMiniPlayerSnapshot } from '../lib/miniPlayer';
import { usePlayerState, type PlayerTrack } from '../lib/player';
import { PlaybackModeButton, VolumeControlButton } from './PlayerControls';
import { SeekBar } from './SeekBar';
import { TrackDisc } from './TrackDisc';
import {
  CloseIcon,
  GripIcon,
  NextIcon,
  PauseIcon,
  PlayIcon,
  PrevIcon,
  StopIcon,
  WaveMark,
} from './icons';

export type MiniPlayerVariant = 'window' | 'pip' | 'floating';

export interface MiniPlayerActions {
  onTogglePlayback: () => void;
  onPrevious: () => void;
  onNext: () => void;
  onSeek: (time: number) => void;
  onStop: () => void;
  onSetVolume: (volume: number) => void;
  onMuteToggle: () => void;
  onCycleMode: () => void;
  onClose: () => void;
}

interface MiniPlayerPanelProps {
  snapshot: MiniPlayerSnapshot;
  actions: MiniPlayerActions;
  variant?: MiniPlayerVariant;
  className?: string;
  dragHandleProps?: HTMLAttributes<HTMLDivElement>;
  dragging?: boolean;
}

const miniControlButtonClass =
  'inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-white/12 bg-white/[0.05] text-rose-soft transition-colors hover:border-ember/40 hover:bg-white/[0.1] hover:text-ink';

function withMiniCover(track: PlayerTrack): PlayerTrack {
  if (track.coverUrl) return track;
  return { ...track, coverUrl: `/api/v1/tracks/${track.id}/cover` };
}

export function MiniPlayerPanel({
  snapshot,
  actions,
  variant = 'floating',
  className,
  dragHandleProps,
  dragging = false,
}: MiniPlayerPanelProps) {
  const track = snapshot.track;
  const duration = snapshot.duration > 0 ? snapshot.duration : track?.durationSec ?? 0;

  return (
    <section
      aria-label="Mini player"
      className={cx(
        'relative flex w-full min-w-0 flex-col gap-2.5 overflow-visible rounded-[1.5rem] border border-white/12 bg-[linear-gradient(135deg,rgba(48,12,25,0.97),rgba(14,3,7,0.98))] p-3 text-ink shadow-[0_30px_80px_-18px_rgba(0,0,0,0.95),0_0_60px_-28px_rgba(255,92,130,0.75),inset_0_1px_0_rgba(255,255,255,0.16)] select-none',
        className,
      )}
    >
      <header className="flex shrink-0 items-center justify-between gap-2">
        <div
          {...dragHandleProps}
          data-testid="mini-player-drag-handle"
          data-tauri-drag-region={variant === 'window' ? 'deep' : undefined}
          style={{
            ...dragHandleProps?.style,
            touchAction: variant === 'floating' ? 'none' : undefined,
          }}
          className={cx(
            'flex min-w-0 flex-1 items-center gap-1.5 rounded-full px-1.5 py-1 text-[0.66rem] font-semibold tracking-[0.08em] text-muted/80 uppercase',
            variant === 'window' && 'cursor-grab active:cursor-grabbing',
            variant === 'floating' &&
              (dragging ? 'cursor-grabbing' : 'cursor-grab active:cursor-grabbing'),
          )}
        >
          <GripIcon
            className={cx(
              'h-3.5 w-3.5 shrink-0',
              variant === 'pip' ? 'text-muted/35' : 'text-muted/60',
            )}
          />
          <WaveMark className="h-3.5 w-3.5 shrink-0" />
          <span className="truncate">UgaasWave Mini</span>
        </div>

        <button
          type="button"
          onClick={actions.onClose}
          aria-label="Close mini window"
          title="Close mini window"
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-white/10 bg-white/[0.04] text-rose-soft transition-colors hover:border-ember/40 hover:bg-white/[0.1] hover:text-ink"
        >
          <CloseIcon className="h-3.5 w-3.5" />
        </button>
      </header>

      {track ? (
        <div className="flex min-h-0 flex-1 flex-col justify-between gap-2.5">
          <div className="flex min-w-0 items-center gap-3">
            <TrackDisc
              track={withMiniCover(track)}
              spinning={snapshot.isPlaying}
              className="h-11 w-11"
            />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-ink">{track.title}</p>
              <p className="truncate text-xs text-muted">{track.artist}</p>
            </div>
            <span className="shrink-0 rounded-full border border-white/10 bg-white/[0.04] px-2 py-0.5 text-[0.62rem] tabular-nums text-muted/80">
              {snapshot.queueLength > 0
                ? `${Math.max(1, snapshot.currentIndex + 1)} / ${snapshot.queueLength}`
                : '1 / 1'}
            </span>
          </div>

          {snapshot.error ? (
            <p role="alert" className="truncate text-[0.68rem] text-danger">
              {snapshot.error}
            </p>
          ) : null}

          <div className="min-w-0">
            <SeekBar
              currentTime={snapshot.currentTime}
              duration={duration}
              buffered={snapshot.buffered}
              onSeek={actions.onSeek}
            />
            <div className="mt-0.5 flex items-center justify-between text-[0.64rem] tabular-nums text-muted">
              <span>{formatDuration(Math.min(snapshot.currentTime, duration))}</span>
              <span>{formatDuration(duration)}</span>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={actions.onPrevious}
                aria-label="Previous track"
                title="Previous track"
                className={miniControlButtonClass}
              >
                <PrevIcon className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={actions.onTogglePlayback}
                aria-label={snapshot.isPlaying ? 'Pause' : 'Play'}
                title={snapshot.isPlaying ? 'Pause' : 'Play'}
                className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-white/15 bg-[linear-gradient(135deg,#ff6b8c,#d91e45_58%,#7c0b24)] text-white shadow-[0_0_22px_rgba(255,61,105,0.45)] transition-[filter] hover:brightness-110"
              >
                {snapshot.isPlaying ? (
                  <PauseIcon className="h-4 w-4" />
                ) : (
                  <PlayIcon className="h-4 w-4" />
                )}
              </button>
              <button
                type="button"
                onClick={actions.onNext}
                aria-label="Next track"
                title="Next track"
                className={miniControlButtonClass}
              >
                <NextIcon className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={actions.onStop}
                aria-label="Stop playback"
                title="Stop"
                className={miniControlButtonClass}
              >
                <StopIcon className="h-4 w-4" />
              </button>
            </div>

            <div className="ml-auto flex items-center gap-1">
              <PlaybackModeButton
                queueKind={snapshot.queueKind}
                repeat={snapshot.repeat}
                shuffle={snapshot.shuffle}
                onCycle={actions.onCycleMode}
              />
              <VolumeControlButton
                volume={snapshot.volume}
                muted={snapshot.muted}
                onVolumeChange={actions.onSetVolume}
                onMuteToggle={actions.onMuteToggle}
              />
            </div>
          </div>
        </div>
      ) : (
        <div className="flex flex-1 flex-col items-center justify-center gap-2 py-6 text-center">
          <div className="flex h-14 w-14 items-center justify-center rounded-full border border-white/10 bg-white/[0.04]">
            <PlayIcon className="h-6 w-6 text-ember/75" />
          </div>
          <p className="text-sm font-semibold text-ink">No track playing</p>
          <p className="text-xs text-muted">Start playback from the main window.</p>
        </div>
      )}
    </section>
  );
}

export function LocalMiniPlayerPanel({
  onClose,
  variant = 'floating',
  className,
  dragHandleProps,
  dragging,
}: {
  onClose: () => void;
  variant?: MiniPlayerVariant;
  className?: string;
  dragHandleProps?: HTMLAttributes<HTMLDivElement>;
  dragging?: boolean;
}) {
  const state = usePlayerState();
  const snapshot = toMiniPlayerSnapshot(state);

  return (
    <MiniPlayerPanel
      snapshot={snapshot}
      variant={variant}
      className={className}
      dragHandleProps={dragHandleProps}
      dragging={dragging}
      actions={{
        onTogglePlayback: state.togglePlayback,
        onPrevious: state.previous,
        onNext: () => state.next(),
        onSeek: state.seek,
        onStop: () => {
          state.stop();
          onClose();
        },
        onSetVolume: (volume) => {
          state.setVolume(volume);
          if (state.muted && volume > 0) state.setMuted(false);
        },
        onMuteToggle: () => {
          if (state.muted || state.volume === 0) {
            if (state.volume === 0) state.setVolume(0.8);
            state.setMuted(false);
          } else {
            state.setMuted(true);
          }
        },
        onCycleMode: state.cyclePlaybackMode,
        onClose,
      }}
    />
  );
}
