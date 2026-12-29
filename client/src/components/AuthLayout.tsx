import type { ReactNode } from 'react';
import { CosmicBackdrop } from './CosmicBackdrop';
import { WaveMark } from './icons';
import { SignalOrb } from './SignalOrb';

export function Brand({ className = '' }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-3 ${className}`}>
      <WaveMark className="h-10 w-10 shrink-0 drop-shadow-[0_0_20px_rgba(255,92,130,0.45)]" />
      <span className="font-display text-[1.3rem] font-semibold leading-none tracking-[-0.035em]">
        UgaasWave
      </span>
    </span>
  );
}

export function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="relative isolate min-h-dvh overflow-hidden">
      <CosmicBackdrop dense />

      <div className="relative z-10 mx-auto grid min-h-dvh w-full max-w-[1260px] items-center gap-10 px-4 py-6 sm:px-6 lg:grid-cols-[minmax(0,1.08fr)_minmax(380px,440px)] lg:gap-16 lg:px-10 lg:py-10">
        <aside className="relative hidden lg:flex lg:flex-col lg:justify-between lg:self-stretch lg:py-4">
          <Brand className="text-ink" />

          <div className="relative py-6">
            <div className="relative mb-2 h-64 w-64 xl:h-72 xl:w-72">
              <SignalOrb className="h-full w-full drop-shadow-[0_0_50px_rgba(217,30,69,0.4)]" />
            </div>
            <h1 className="max-w-[31rem] font-display text-[clamp(2.75rem,4.4vw,4.35rem)] font-semibold leading-[0.98] tracking-[-0.05em] text-ink">
              A private frequency for the music you keep.
            </h1>
            <p className="mt-6 max-w-md text-sm leading-relaxed text-rose-soft/70">
              Import, keep and play your music from anywhere.
            </p>
          </div>

          <p className="max-w-xs text-xs leading-relaxed text-muted/65">
            Self-hosted. Single-owner.
          </p>
        </aside>

        <main className="flex w-full flex-col items-center justify-center">
          <div className="mb-6 lg:hidden">
            <Brand className="text-ink" />
          </div>

          <div className="uw-rise relative w-full max-w-[440px] overflow-hidden rounded-[2rem] border border-white/12 bg-[linear-gradient(155deg,rgba(48,12,25,0.78),rgba(14,3,7,0.88))] p-6 shadow-[0_40px_120px_-30px_rgba(0,0,0,0.9),0_0_80px_-40px_rgba(217,30,69,0.7),inset_0_1px_0_rgba(255,255,255,0.14)] backdrop-blur-2xl sm:p-8">
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -right-24 -top-24 h-56 w-56 rounded-full bg-[radial-gradient(circle,rgba(255,92,130,0.28),transparent_68%)] blur-2xl"
            />
            <div className="relative">{children}</div>
          </div>
        </main>
      </div>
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
      <h2 className="font-display text-[2rem] font-semibold leading-tight tracking-[-0.04em] text-ink sm:text-[2.25rem]">
        {title}
      </h2>
      <p className="mt-2.5 text-sm leading-relaxed text-rose-soft/70">{description}</p>
    </div>
  );
}
