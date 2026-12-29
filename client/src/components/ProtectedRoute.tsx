import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useMeQuery } from '../api/auth';
import { isUnauthenticatedError } from '../lib/errors';
import { getErrorMessage } from '../lib/errors';
import { CosmicBackdrop } from './CosmicBackdrop';
import { Spinner, WaveMark } from './icons';
import { Alert, Button } from './ui';

export function FullPageLoading({ label = 'Loading…' }: { label?: string }) {
  return (
    <div
      className="relative isolate flex min-h-dvh items-center justify-center px-6"
      role="status"
      aria-live="polite"
    >
      <CosmicBackdrop />
      <div className="uw-glass relative z-10 flex flex-col items-center gap-4 rounded-[2rem] px-8 py-7 text-center">
        <WaveMark className="h-12 w-12 drop-shadow-[0_0_24px_rgba(255,92,130,0.5)]" />
        <p className="flex items-center gap-2 text-sm text-rose-soft/80">
          <Spinner className="h-4 w-4" />
          {label}
        </p>
      </div>
    </div>
  );
}

export default function ProtectedRoute() {
  const meQuery = useMeQuery();
  const location = useLocation();

  if (meQuery.isPending) {
    return <FullPageLoading label="Opening your archive…" />;
  }

  if (meQuery.isError && !isUnauthenticatedError(meQuery.error)) {
    return (
      <div className="relative isolate flex min-h-dvh items-center justify-center px-5 py-10">
        <CosmicBackdrop />
        <div className="uw-glass relative z-10 w-full max-w-md space-y-5 rounded-[2rem] p-7">
          <div className="flex items-center gap-3">
            <WaveMark className="h-10 w-10 drop-shadow-[0_0_20px_rgba(255,92,130,0.45)]" />
            <span className="font-display text-xl font-semibold tracking-[-0.03em] text-ink">
              UgaasWave
            </span>
          </div>
          <Alert tone="error">
            Couldn&apos;t check your session. {getErrorMessage(meQuery.error)}
          </Alert>
          <Button onClick={() => void meQuery.refetch()} pending={meQuery.isFetching}>
            Try again
          </Button>
        </div>
      </div>
    );
  }

  if (!meQuery.data) {
    return (
      <Navigate
        to="/login"
        replace
        state={{ from: `${location.pathname}${location.search}` }}
      />
    );
  }

  return <Outlet />;
}
