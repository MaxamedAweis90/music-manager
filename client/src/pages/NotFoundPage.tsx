import { Link } from 'react-router-dom';
import { CosmicBackdrop } from '../components/CosmicBackdrop';
import { WaveMark } from '../components/icons';

export default function NotFoundPage() {
  return (
    <div className="relative isolate flex min-h-dvh items-center justify-center px-5 text-center">
      <CosmicBackdrop />
      <div className="uw-glass uw-rise relative z-10 flex max-w-md flex-col items-center gap-5 rounded-[2rem] px-8 py-10">
        <WaveMark className="h-14 w-14 drop-shadow-[0_0_24px_rgba(255,92,130,0.5)]" />
        <div>
          <h1 className="font-display text-3xl font-semibold tracking-[-0.035em] text-ink">
            Page not found
          </h1>
          <p className="mt-2 text-sm text-muted">That address is not part of UgaasWave.</p>
        </div>
        <Link
          to="/library"
          className="uw-cta inline-flex min-h-11 items-center rounded-full border border-white/15 px-5 py-2.5 text-sm font-semibold text-white transition-[filter,transform] hover:-translate-y-0.5 hover:brightness-110"
        >
          Go to Library
        </Link>
      </div>
    </div>
  );
}
