import type { ReactNode } from 'react';
import { WaveMark } from './icons';

function SignalArt() {
  return (
    <svg
      viewBox="0 0 520 520"
      className="pointer-events-none absolute -bottom-44 -right-44 h-[540px] w-[540px]"
      aria-hidden="true"
      focusable="false"
    >
      <g fill="none" stroke="#edf1ea">
        <circle cx="260" cy="260" r="72" strokeOpacity="0.16" />
        <circle cx="260" cy="260" r="112" strokeOpacity="0.12" />
        <circle cx="260" cy="260" r="152" strokeOpacity="0.09" />
        <circle cx="260" cy="260" r="194" strokeOpacity="0.07" />
        <circle cx="260" cy="260" r="238" strokeOpacity="0.05" />
      </g>
      <circle cx="260" cy="260" r="36" fill="none" stroke="#d98a2b" strokeOpacity="0.55" strokeWidth="1.6" />
      <circle cx="260" cy="260" r="7" fill="#d98a2b" fillOpacity="0.85" />
      <path
        d="M28 260c22 0 30-44 52-44s30 88 52 88 30-116 52-116 30 144 52 144 30-104 52-104 30 68 52 68 30-36 52-36"
        fill="none"
        stroke="#edf1ea"
        strokeOpacity="0.28"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function Brand({ className = '' }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-3 ${className}`}>
      <WaveMark className="h-9 w-9 shrink-0" />
      <span className="font-display text-[1.35rem] font-semibold leading-none tracking-[-0.01em]">
        UgaasWave
      </span>
    </span>
  );
}

export function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="min-h-dvh bg-mist lg:grid lg:grid-cols-[minmax(380px,44%)_minmax(0,1fr)]">
      <aside className="relative overflow-hidden bg-spruce-deep px-6 py-6 text-mist sm:px-8 lg:flex lg:min-h-dvh lg:flex-col lg:justify-between lg:px-12 lg:py-11">
        <div className="relative z-10 lg:hidden">
          <Brand className="text-surface" />
        </div>
        <div className="relative z-10 hidden lg:flex lg:flex-col lg:justify-between lg:gap-10">
          <div className="flex items-center gap-3">
            <Brand className="text-surface" />
          </div>
          <div className="max-w-[24rem]">
            <h1 className="font-display text-[clamp(2.75rem,4.2vw,4rem)] font-medium leading-[1.03] tracking-[-0.015em] text-surface">
              A private frequency for the music you keep.
            </h1>
            <p className="mt-6 max-w-sm text-sm leading-relaxed text-mist/70">
              Import from YouTube, keep copies on your own disk and database, and listen from
              wherever you sign in.
            </p>
          </div>
          <p className="max-w-xs text-xs leading-relaxed text-mist/50">
            Self-hosted music archive. Access is limited to the owner&apos;s account.
          </p>
        </div>
        <SignalArt />
      </aside>
      <main className="flex justify-center px-5 py-10 sm:px-8 lg:min-h-dvh lg:items-center lg:px-12">
        <div className="uw-rise w-full max-w-[420px]">{children}</div>
      </main>
    </div>
  );
}

export function AuthHeading({
  title,
  description,
}: {
  title: string;
  description: ReactNode;
}) {
  return (
    <div className="mb-7">
      <h2 className="font-display text-[2rem] font-semibold leading-tight tracking-[-0.015em] text-ink sm:text-[2.15rem]">
        {title}
      </h2>
      <p className="mt-2.5 text-sm leading-relaxed text-muted">{description}</p>
    </div>
  );
}
