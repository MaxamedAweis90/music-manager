import { Link } from 'react-router-dom';
import { WaveMark } from '../components/icons';

export default function NotFoundPage() {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-5 bg-mist px-5 text-center">
      <WaveMark className="h-12 w-12" />
      <div>
        <h1 className="font-display text-3xl font-semibold text-ink">Page not found</h1>
        <p className="mt-2 text-sm text-muted">That address is not part of UgaasWave.</p>
      </div>
      <Link
        to="/library"
        className="inline-flex min-h-11 items-center rounded-field bg-spruce px-4 py-2.5 text-sm font-medium text-white transition-colors hover:bg-spruce-deep"
      >
        Go to Library
      </Link>
    </div>
  );
}
