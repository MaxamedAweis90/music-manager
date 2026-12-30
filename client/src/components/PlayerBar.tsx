import { useState } from 'react';
import { usePlayerShortcuts } from '../hooks/usePlayerShortcuts';
import { SeekBar } from './SeekBar';
import { FullPlayer } from './FullPlayer';
import { TrackDisc } from './TrackDisc';
import {
  ExpandIcon,
  NextIcon,
  PauseIcon,
  PlayIcon,
  PrevIcon,
  QueueIcon,
  StopIcon,
  VolumeIcon,
} from './icons';
import { formatDuration } from '../lib/format';
import { usePlayerState } from '../lib/player';
import { QueueDrawer } from './QueueDrawer';

const controlButtonClass =
  'inline-flex h-10 w-10 items-center justify-center rounded-full border border-white/15 bg-white/[0.06] text-ink transition-colors hover:border-ember/40 hover:bg-white/[0.1]';

const primaryButtonClass =
  'inline-flex h-11 w-11 items-center justify-center rounded-full border border-white/15 bg-[linear-gradient(135deg,#ff6b8c,#d91e45_58%,#7c0b24)] text-white shadow-[0_0_22px_rgba(255,61,105,0.45)] transition-[filter] hover:brightness-110';

export function PlayerBar() {
  usePlayerShortcuts();
  const state = usePlayerState();
  const [expanded, setExpanded] = useState(false);
  const [queueOpen, setQueueOpen] = useState(false);

  if (!state.track) return null;

  const track = state.track;
  const duration = state.duration > 0 ? state.duration : track.durationSec ?? 0;
  const totalLabel = formatDuration(duration);

  return (
    <>
      {expanded ? (
        <FullPlayer onClose={() => setExpanded(false)} />
      ) : (
        <footer
          aria-label="Player"
          className="fixed right-3 bottom-[5.5rem] left-3 z-40 sm:right-5 sm:bottom-5 sm:left-auto sm:w-[400px] lg:right-6 lg:bottom-6"
        >
          <div className="relative overflow-hidden rounded-[1.55rem] border border-white/15 bg-[linear-gradient(120deg,rgba(48,12,25,0.94),rgba(14,3,7,0.96))] p-3 shadow-[0_30px_80px_-18px_rgba(0,0,0,0.95),0_0_60px_-28px_rgba(255,92,130,0.75),inset_0_1px_0_rgba(255,255,255,0.16)] backdrop-blur-2xl">
            <div className="flex items-center gap-3">
              <TrackDisc track={track} spinning={state.isPlaying} className="h-12 w-12" />
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold text-ink">{track.title}</p>
                <p className="truncate text-xs text-muted">{track.artist}</p>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setExpanded(true)}
                  aria-label="Open full player"
                  title="Open full player"
                  className={controlButtonClass}
                >
                  <ExpandIcon className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => setQueueOpen(true)}
                  aria-label="Open queue"
                  title="Queue"
                  className={controlButtonClass}
                >
                  <QueueIcon className="h-4 w-4" />
                </button>
              </div>
            </div>

            {state.error ? (
              <p role="alert" className="mt-2.5 text-xs leading-snug text-danger">
                {state.error}
              </p>
            ) : null}

            <div className="relative mt-3">
              <SeekBar
                currentTime={state.currentTime}
                duration={duration}
                buffered={state.buffered}
                onSeek={(time) => state.seek(time)}
              />
              <div className="mt-1 flex items-center justify-between text-[0.68rem] tabular-nums text-muted">
                <span>{formatDuration(Math.min(state.currentTime, duration))}</span>
                <span>{totalLabel}</span>
              </div>
            </div>

            <div className="relative mt-2.5 flex items-center gap-2">
              <div className="flex items-center gap-1">
                <button
                  type="button"
                  onClick={() => state.previous()}
                  aria-label="Previous track"
                  title="Previous track"
                  className={controlButtonClass}
                >
                  <PrevIcon className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => state.togglePlayback()}
                  aria-label={state.isPlaying ? 'Pause' : 'Play'}
                  title={state.isPlaying ? 'Pause' : 'Play'}
                  className={primaryButtonClass}
                >
                  {state.isPlaying ? (
                    <PauseIcon className="h-4 w-4" />
                  ) : (
                    <PlayIcon className="h-4 w-4" />
                  )}
                </button>
                <button
                  type="button"
                  onClick={() => state.next()}
                  aria-label="Next track"
                  title="Next track"
                  className={controlButtonClass}
                >
                  <NextIcon className="h-4 w-4" />
                </button>
                <button
                  type="button"
                  onClick={() => state.stop()}
                  aria-label="Stop playback"
                  title="Stop"
                  className={controlButtonClass}
                >
                  <StopIcon className="h-4 w-4" />
                </button>
              </div>

              <div className="ml-auto flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => state.toggleMute()}
                  aria-label={state.muted ? 'Unmute' : 'Mute'}
                  title={state.muted ? 'Unmute' : 'Mute'}
                  className={controlButtonClass}
                >
                  <VolumeIcon className="h-4 w-4" />
                </button>
                <input
                  type="range"
                  aria-label="Volume"
                  min={0}
                  max={1}
                  step={0.01}
                  value={state.muted ? 0 : state.volume}
                  onChange={(event) => {
                    const value = Number(event.target.value);
                    state.setVolume(value);
                    if (state.muted && value > 0) state.setMuted(false);
                  }}
                  className="h-9 w-20 cursor-pointer"
                />
              </div>
            </div>
          </div>
        </footer>
      )}
      <QueueDrawer open={queueOpen} onClose={() => setQueueOpen(false)} />
    </>
  );
}
