import { useState } from 'react';
import { cx } from '../lib/cx';
import type { PlayerTrack } from '../lib/player';

function DiscFallback() {
  return (
    <div className="relative flex h-full w-full items-center justify-center bg-[radial-gradient(circle_at_34%_28%,#ff8eab,#d91e45_44%,#5c0a1d_78%,#260611_100%)]">
      <svg viewBox="0 0 120 120" className="h-[74%] w-[74%] opacity-90" aria-hidden="true">
        <path
          d="M18 58h13c5.5-21 11-21 16.5 0s11 21 16.5 0 11-19.5 16.5-5.5"
          fill="none"
          stroke="#fff3f5"
          strokeWidth="4.2"
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        <text
          x="60"
          y="93"
          textAnchor="middle"
          fontSize="6.4"
          fontWeight="600"
          letterSpacing="2.4"
          fill="#fff3f5"
          fillOpacity="0.68"
        >
          UGAASWAVE
        </text>
      </svg>
    </div>
  );
}

export function TrackDisc({
  track,
  spinning = false,
  className,
}: {
  track: PlayerTrack;
  spinning?: boolean;
  className?: string;
}) {
  const [failedUrl, setFailedUrl] = useState<string | null>(null);
  const showCover = Boolean(track.coverUrl) && failedUrl !== track.coverUrl;

  return (
    <div
      role="img"
      aria-label={`${track.title} cover art`}
      className={cx(
        'relative aspect-square shrink-0 rounded-full border border-white/20 bg-[#1b0710] shadow-[0_22px_50px_-20px_rgba(0,0,0,0.95),0_0_0_1px_rgba(255,255,255,0.05)_inset]',
        className,
      )}
    >
      <div
        className={cx(
          'absolute inset-0 overflow-hidden rounded-full',
          spinning && 'uw-spin-slow',
        )}
      >
        {showCover ? (
          <img
            src={track.coverUrl}
            alt=""
            loading="lazy"
            draggable={false}
            onError={() => setFailedUrl(track.coverUrl ?? null)}
            className="h-full w-full object-cover"
          />
        ) : (
          <DiscFallback />
        )}
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 rounded-full bg-[radial-gradient(circle,transparent_58%,rgba(0,0,0,0.14)_70%,transparent_76%,rgba(0,0,0,0.28)_100%)]"
        />
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 rounded-full bg-[linear-gradient(130deg,rgba(255,255,255,0.28),transparent_34%,transparent_70%,rgba(0,0,0,0.3))]"
        />
      </div>
      <div
        aria-hidden="true"
        className="absolute top-1/2 left-1/2 h-[11%] w-[11%] -translate-x-1/2 -translate-y-1/2 rounded-full border border-white/35 bg-void shadow-[0_0_0_2px_rgba(7,2,5,0.35)]"
      />
    </div>
  );
}
