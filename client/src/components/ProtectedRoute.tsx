import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useMeQuery } from '../api/auth';
import { isUnauthenticatedError } from '../lib/errors';
import { getErrorMessage } from '../lib/errors';
import { CosmicBackdrop } from './CosmicBackdrop';
import { WaveMark } from './icons';
import { Skeleton } from './Skeleton';
import { Alert, Button } from './ui';

export function FullPageLoading({ label = 'Loading…' }: { label?: string }) {
  return (
    <div
      className="relative isolate flex min-h-dvh items-center justify-center px-6"
      role="status"
      aria-live="polite"
    >
      <CosmicBackdrop />
      <span className="sr-only">{label}</span>
      <div
        aria-hidden="true"
        className="uw-glass relative z-10 flex flex-col items-center gap-4 rounded-[2rem] px-8 py-7"
      >
        <Skeleton className="h-12 w-12 rounded-2xl" />
        <div className="space-y-2">
          <Skeleton className="mx-auto h-3 w-36 rounded-full" />
          <Skeleton className="mx-auto h-2.5 w-24 rounded-full" />
        </div>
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
