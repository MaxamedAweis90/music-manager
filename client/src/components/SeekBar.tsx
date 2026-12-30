import { cx } from '../lib/cx';

function clampRatio(value: number): number {
  if (!Number.isFinite(value) || value < 0) return 0;
  return Math.min(1, value);
}

export function SeekBar({
  currentTime,
  duration,
  buffered,
  onSeek,
  className,
  ariaLabel = 'Seek',
}: {
  currentTime: number;
  duration: number;
  buffered: number;
  onSeek: (time: number) => void;
  className?: string;
  ariaLabel?: string;
}) {
  const total = Number.isFinite(duration) && duration > 0 ? duration : 0;
  const safeCurrent = total > 0 ? clampRatio(currentTime / total) : 0;
  const safeBuffered = total > 0 ? clampRatio(buffered / total) : 0;
  const playedSeconds = total > 0 ? Math.min(total, Math.max(0, currentTime)) : 0;

  return (
    <div className={cx('relative flex h-5 items-center', className)}>
      <div
        aria-hidden="true"
        className="absolute h-1.5 w-full overflow-hidden rounded-full bg-white/10"
      >
        <div
          className="h-full bg-white/18"
          style={{ width: `${safeBuffered * 100}%` }}
        />
        <div
          className="h-full bg-gradient-to-r from-ember to-rose"
          style={{ width: `${safeCurrent * 100}%` }}
        />
      </div>
      <input
        type="range"
        aria-label={ariaLabel}
        min={0}
        max={total > 0 ? total : 0}
        step={0.1}
        value={total > 0 ? playedSeconds : 0}
        disabled={total <= 0}
        onChange={(event) => onSeek(Number(event.target.value))}
        className="uw-range absolute inset-0 h-5 w-full cursor-pointer"
      />
    </div>
  );
}
