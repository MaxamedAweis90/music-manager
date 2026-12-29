import { Navigate, Outlet, useLocation } from 'react-router-dom';
import { useMeQuery } from '../api/auth';
import { isUnauthenticatedError } from '../lib/errors';
import { getErrorMessage } from '../lib/errors';
import { Spinner, WaveMark } from './icons';
import { Alert, Button } from './ui';

export function FullPageLoading({ label = 'Loading…' }: { label?: string }) {
  return (
    <div
      className="flex min-h-dvh items-center justify-center bg-mist px-6"
      role="status"
      aria-live="polite"
    >
      <div className="flex flex-col items-center gap-4 text-center">
        <WaveMark className="h-11 w-11" />
        <p className="flex items-center gap-2 text-sm text-muted">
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
      <div className="flex min-h-dvh items-center justify-center bg-mist px-5 py-10">
        <div className="w-full max-w-md space-y-5">
          <div className="flex items-center gap-3">
            <WaveMark className="h-10 w-10" />
            <span className="font-display text-xl font-semibold text-ink">UgaasWave</span>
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
