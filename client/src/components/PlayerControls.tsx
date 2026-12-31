import { cx } from '../lib/cx';
import { usePlayerState } from '../lib/player';
import {
  RepeatIcon,
  RepeatOneIcon,
  ShuffleIcon,
  VolumeHighIcon,
  VolumeMuteIcon,
} from './icons';

const controlClass =
  'inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border transition-colors';

type PlaybackMode = 'off' | 'one' | 'loop' | 'random';

const MODE_LABELS: Record<PlaybackMode, string> = {
  off: 'Off',
  one: 'Repeat one',
  loop: 'Loop playlist',
  random: 'Random play',
};

const PLAYLIST_NEXT_MODE: Record<PlaybackMode, PlaybackMode> = {
  off: 'one',
  one: 'loop',
  loop: 'random',
  random: 'off',
};

const TRACKS_NEXT_MODE: Record<PlaybackMode, PlaybackMode> = {
  off: 'one',
  one: 'off',
  loop: 'one',
  random: 'one',
};

export function PlayerModeControl({ className }: { className?: string }) {
  const { queueKind, repeat, shuffle, cyclePlaybackMode } = usePlayerState();
  const isPlaylist = queueKind === 'playlist';
  const mode: PlaybackMode = isPlaylist
    ? shuffle
      ? 'random'
      : repeat === 'one'
        ? 'one'
        : repeat === 'all'
          ? 'loop'
          : 'off'
    : repeat === 'one'
      ? 'one'
      : 'off';
  const nextMode = (isPlaylist ? PLAYLIST_NEXT_MODE : TRACKS_NEXT_MODE)[mode] ?? 'off';
  const Icon = mode === 'one' ? RepeatOneIcon : mode === 'random' ? ShuffleIcon : RepeatIcon;
  const active = mode !== 'off';

  return (
    <button
      type="button"
      onClick={cyclePlaybackMode}
      aria-label={`Playback mode: ${MODE_LABELS[mode]}`}
      title={`Playback mode: ${MODE_LABELS[mode]} — click for ${MODE_LABELS[nextMode]}`}
      className={cx(
        controlClass,
        active
          ? 'border-rose/45 bg-rose/12 text-rose-soft shadow-[0_0_18px_-10px_rgba(255,92,130,0.55)]'
          : 'border-white/12 bg-white/[0.05] text-rose-soft hover:border-ember/40 hover:bg-white/[0.1] hover:text-ink',
        className,
      )}
    >
      <span key={mode} className="uw-mode-swap inline-flex">
        <Icon className="h-4 w-4" />
      </span>
    </button>
  );
}

export function PlayerVolumeControl({ className }: { className?: string }) {
  const { volume, muted, setVolume, setMuted } = usePlayerState();
  const volumePercent = Math.round((muted ? 0 : volume) * 100);

  function handleVolumeChange(nextVolume: number): void {
    setVolume(nextVolume);
    if (muted && nextVolume > 0) setMuted(false);
  }

  function handleMuteToggle(): void {
    if (muted || volume === 0) {
      if (volume === 0) setVolume(0.8);
      setMuted(false);
    } else {
      setMuted(true);
    }
  }

  return (
    <div className={cx('group relative flex shrink-0 items-center', className)}>
      <button
        type="button"
        onClick={handleMuteToggle}
        aria-label={muted || volume === 0 ? 'Unmute' : 'Mute'}
        title={muted || volume === 0 ? 'Unmute' : 'Mute'}
        className={cx(
          controlClass,
          'border-white/12 bg-white/[0.05] text-rose-soft hover:border-ember/40 hover:bg-white/[0.1] hover:text-ink',
        )}
      >
        {muted || volume === 0 ? (
          <VolumeMuteIcon className="h-4 w-4" />
        ) : (
          <VolumeHighIcon className="h-4 w-4" />
        )}
      </button>

      <div
        role="group"
        aria-label="Volume"
        className="pointer-events-none invisible absolute bottom-full left-1/2 z-30 mb-2 flex -translate-x-1/2 translate-y-1 flex-col items-center gap-1.5 rounded-[1.1rem] border border-white/12 bg-[#1b0810]/95 px-2.5 py-2.5 opacity-0 shadow-[0_18px_45px_-18px_rgba(0,0,0,0.9)] backdrop-blur-xl transition-all duration-200 group-hover:pointer-events-auto group-hover:visible group-hover:translate-y-0 group-hover:opacity-100 group-focus-within:pointer-events-auto group-focus-within:visible group-focus-within:translate-y-0 group-focus-within:opacity-100"
      >
        <div className="relative flex h-20 w-5 items-center justify-center">
          <div
            aria-hidden="true"
            className="absolute h-1.5 w-20 rotate-[-90deg] overflow-hidden rounded-full bg-white/10"
          >
            <div
              className="h-full rounded-full bg-gradient-to-r from-ember to-rose"
              style={{ width: `${volumePercent}%` }}
            />
          </div>
          <input
            type="range"
            aria-label="Volume"
            aria-valuetext={`${volumePercent}%`}
            min={0}
            max={1}
            step={0.01}
            value={muted ? 0 : volume}
            onChange={(event) => handleVolumeChange(Number(event.target.value))}
            className="uw-range absolute h-5 w-20 rotate-[-90deg] cursor-pointer"
          />
        </div>
        <span
          aria-hidden="true"
          className="text-[0.62rem] tabular-nums text-muted"
        >
          {volumePercent}%
        </span>
      </div>
    </div>
  );
}
