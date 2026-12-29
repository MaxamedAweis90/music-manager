import { useState } from 'react';
import { tracksApi } from '../../api/tracks';
import { cx } from '../../lib/cx';

function CoverFallback() {
  return (
    <div className="relative flex h-full w-full items-center justify-center bg-[radial-gradient(circle_at_32%_26%,#ff8eab,#d91e45_44%,#5c0a1d_78%,#260611_100%)]">
      <svg viewBox="0 0 80 80" className="h-[68%] w-[68%] opacity-85" aria-hidden="true">
        <path
          d="M12 40h8.5c3.7-14 7.4-14 11.1 0s7.4 14 11.1 0 7.4-13 11.1-3.7"
          fill="none"
          stroke="#fff3f5"
          strokeWidth="3.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
      </svg>
    </div>
  );
}

export function TrackCover({
  track,
  className,
}: {
  track: { id: string; title: string; hasCover: boolean };
  className?: string;
}) {
  const [failedId, setFailedId] = useState<string | null>(null);
  const showCover = track.hasCover && failedId !== track.id;

  return (
    <div
      className={cx(
        'relative shrink-0 overflow-hidden rounded-[1.1rem] border border-white/15 bg-[#1b0710] shadow-[0_16px_36px_-18px_rgba(0,0,0,0.95),inset_0_1px_0_rgba(255,255,255,0.12)]',
        className,
      )}
    >
      {showCover ? (
        <img
          src={tracksApi.coverUrl(track.id)}
          alt={`${track.title} cover art`}
          loading="lazy"
          draggable={false}
          onError={() => setFailedId(track.id)}
          className="h-full w-full object-cover"
        />
      ) : (
        <div role="img" aria-label={`${track.title} cover art`} className="h-full w-full">
          <CoverFallback />
        </div>
      )}
      <span
        aria-hidden="true"
        className="pointer-events-none absolute inset-0 rounded-[1.1rem] ring-1 ring-white/10 ring-inset"
      />
    </div>
  );
}
