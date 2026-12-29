import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { stopTrack, togglePlayback, usePlayerState, type PlayerTrack } from '../lib/player';
import { FullPlayer } from './FullPlayer';
import { TrackDisc } from './TrackDisc';
import { ExpandIcon, PauseIcon, PlayIcon, StopIcon } from './icons';

const miniControlClass =
  'inline-flex h-10 w-10 items-center justify-center rounded-full border border-white/15 bg-white/[0.06] text-ink transition-colors hover:border-ember/40 hover:bg-white/[0.1]';

function MiniPlayer({
  track,
  isPlaying,
  onExpand,
  expandRef,
}: {
  track: PlayerTrack;
  isPlaying: boolean;
  onExpand: () => void;
  expandRef: RefObject<HTMLButtonElement | null>;
}) {
  return (
    <footer
      aria-label="Player"
      className="fixed right-3 bottom-[5.5rem] left-3 z-40 sm:right-5 sm:bottom-5 sm:left-auto sm:w-[368px] lg:right-6 lg:bottom-6"
    >
      <div className="uw-rise relative overflow-hidden rounded-[1.55rem] border border-white/15 bg-[linear-gradient(120deg,rgba(48,12,25,0.94),rgba(14,3,7,0.96))] p-3 shadow-[0_30px_80px_-18px_rgba(0,0,0,0.95),0_0_60px_-28px_rgba(255,92,130,0.75),inset_0_1px_0_rgba(255,255,255,0.16)] backdrop-blur-2xl">
        <div
          aria-hidden="true"
          className="pointer-events-none absolute -top-16 -right-12 h-36 w-36 rounded-full bg-[radial-gradient(circle,rgba(255,92,130,0.32),transparent_68%)] blur-2xl"
        />
        <div className="relative flex items-center gap-3">
          <TrackDisc track={track} spinning={isPlaying} className="h-12 w-12" />

          <div className="min-w-0 flex-1">
            <p className="truncate text-sm font-semibold text-ink">{track.title}</p>
            <p className="truncate text-xs text-muted">{track.artist}</p>
          </div>

          <div className="flex shrink-0 items-center gap-1.5">
            <button
              ref={expandRef}
              type="button"
              onClick={onExpand}
              aria-label="Open full player"
              title="Open full player"
              className={miniControlClass}
            >
              <ExpandIcon className="h-4 w-4" />
            </button>
            <button
              type="button"
              onClick={togglePlayback}
              aria-label={isPlaying ? 'Pause' : 'Play'}
              title={isPlaying ? 'Pause' : 'Play'}
              className={miniControlClass}
            >
              {isPlaying ? <PauseIcon className="h-4 w-4" /> : <PlayIcon className="h-4 w-4" />}
            </button>
            <button
              type="button"
              onClick={stopTrack}
              aria-label="Stop playback"
              title="Stop"
              className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-white/15 bg-[linear-gradient(135deg,#ff6b8c,#d91e45_58%,#7c0b24)] text-white shadow-[0_0_22px_rgba(255,61,105,0.45),inset_0_1px_0_rgba(255,255,255,0.35)] transition-[filter] hover:brightness-110"
            >
              <StopIcon className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="relative mt-2.5 flex items-center gap-2 px-0.5" aria-hidden="true">
          <span className="h-1 flex-1 overflow-hidden rounded-full bg-white/10">
            <span
              className={`block h-full w-1/3 rounded-full bg-gradient-to-r from-ember to-rose ${
                isPlaying ? 'uw-pulse-soft' : 'opacity-45'
              }`}
            />
          </span>
          <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-rose shadow-[0_0_10px_rgba(255,92,130,0.9)]" />
        </div>
      </div>
    </footer>
  );
}

export function PlayerBar() {
  const { track, isPlaying } = usePlayerState();
  const [expanded, setExpanded] = useState(false);
  const expandRef = useRef<HTMLButtonElement>(null);
  const wasExpanded = useRef(false);

  const closeExpanded = useCallback(() => setExpanded(false), []);

  useEffect(() => {
    if (wasExpanded.current && !expanded) {
      expandRef.current?.focus();
    }
    wasExpanded.current = expanded;
  }, [expanded]);

  if (!track) return null;

  return (
    <>
      {expanded ? (
        <FullPlayer onClose={closeExpanded} />
      ) : (
        <MiniPlayer
          track={track}
          isPlaying={isPlaying}
          onExpand={() => setExpanded(true)}
          expandRef={expandRef}
        />
      )}
    </>
  );
}
