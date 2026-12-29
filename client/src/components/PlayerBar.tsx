import { NextIcon, PlayIcon, PrevIcon, VolumeIcon, WaveMark } from './icons';

export function PlayerBar() {
  return (
    <footer
      aria-label="Player"
      className="fixed inset-x-0 bottom-0 z-20 border-t border-line bg-surface/95 backdrop-blur supports-[backdrop-filter]:bg-surface/85"
    >
      <div className="mx-auto flex h-[76px] max-w-6xl items-center gap-3 px-4 sm:gap-4 sm:px-6">
        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-dashed border-line bg-mist">
          <WaveMark className="h-7 w-7 opacity-60" />
        </div>

        <div className="min-w-0 flex-1">
          <p className="truncate text-sm font-medium text-ink">Nothing playing</p>
          <p className="hidden truncate text-xs text-muted sm:block">
            Your play queue will appear here once the library has tracks.
          </p>
        </div>

        <div className="hidden h-1 w-24 rounded-full bg-spruce-soft md:block" aria-hidden="true" />

        <div className="flex shrink-0 items-center gap-0.5" aria-label="Playback controls (placeholder)">
          <button
            type="button"
            disabled
            aria-label="Previous track (not available yet)"
            className="inline-flex h-10 w-10 items-center justify-center rounded-full text-muted disabled:cursor-not-allowed disabled:opacity-45"
          >
            <PrevIcon className="h-5 w-5" />
          </button>
          <button
            type="button"
            disabled
            aria-label="Play (not available yet)"
            className="inline-flex h-11 w-11 items-center justify-center rounded-full bg-spruce-soft text-spruce-deep disabled:cursor-not-allowed disabled:opacity-60"
          >
            <PlayIcon className="h-4.5 w-4.5" />
          </button>
          <button
            type="button"
            disabled
            aria-label="Next track (not available yet)"
            className="inline-flex h-10 w-10 items-center justify-center rounded-full text-muted disabled:cursor-not-allowed disabled:opacity-45"
          >
            <NextIcon className="h-5 w-5" />
          </button>
        </div>

        <div className="hidden items-center gap-2 text-muted lg:flex">
          <VolumeIcon className="h-5 w-5" />
          <span className="h-1 w-16 rounded-full bg-spruce-soft" aria-hidden="true" />
        </div>
      </div>
    </footer>
  );
}
