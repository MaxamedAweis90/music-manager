import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, Navigate, useLocation, useNavigate } from 'react-router-dom';
import { ApiError } from '../api/http';
import { authApi, authKeys, useMeQuery } from '../api/auth';
import { AuthHeading, AuthLayout } from '../components/AuthLayout';
import { Skeleton } from '../components/Skeleton';
import { Alert, Button, FormField, inputClass } from '../components/ui';
import { cx } from '../lib/cx';
import { getAuthNotice, setAuthNotice } from '../lib/authNotice';
import { getErrorMessage } from '../lib/errors';

interface LoginLocationState {
  from?: unknown;
  reset?: boolean;
  notice?: unknown;
}

function safeNextPath(from: unknown): string {
  if (typeof from === 'string' && from.startsWith('/') && !from.startsWith('//')) {
    return from;
  }
  return '/library';
}

export default function LoginPage() {
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const meQuery = useMeQuery();
  const state = (location.state ?? null) as LoginLocationState | null;
  const nextPath = safeNextPath(state?.from);
  const notice =
    state?.reset === true
      ? 'Password updated. Sign in with your new password.'
      : typeof state?.notice === 'string'
        ? state.notice
        : getAuthNotice();

  const [step, setStep] = useState<
    { kind: 'credentials' } | { kind: 'otp'; challengeId: string; email: string }
  >({ kind: 'credentials' });
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);

  const loginMutation = useMutation({
    mutationFn: (input: { email: string; password: string }) =>
      authApi.login(input.email, input.password),
  });

  async function enterApp(): Promise<void> {
    setAuthNotice(null);
    const me = await authApi.me();
    queryClient.setQueryData(authKeys.me, me);
    queryClient.removeQueries({ queryKey: authKeys.sessions, exact: true });
    navigate(nextPath, { replace: true });
  }

  async function handleCredentialsSubmit(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setError(null);
    setAuthNotice(null);

    const trimmedEmail = email.trim();
    if (!trimmedEmail) {
      setError('Enter your email address.');
      return;
    }
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmedEmail)) {
      setError('Enter a valid email address.');
      return;
    }
    if (!password) {
      setError('Enter your password.');
      return;
    }

    try {
      const result = await loginMutation.mutateAsync({ email: trimmedEmail, password });
      if (result.status === 'authenticated') {
        await enterApp();
        return;
      }
      setPassword('');
      setStep({ kind: 'otp', challengeId: result.challengeId, email: trimmedEmail });
    } catch (err) {
      setError(getErrorMessage(err));
    }
  }

  if (meQuery.data && step.kind === 'credentials') {
    return <Navigate to={nextPath} replace />;
  }

  if (meQuery.isPending && step.kind === 'credentials') {
    return (
      <AuthLayout>
        <div role="status" aria-label="Checking your session">
          <span className="sr-only">Checking your session…</span>
          <div aria-hidden="true" className="space-y-7">
            <div className="space-y-3">
              <Skeleton className="h-8 w-36 rounded-full" />
              <Skeleton className="h-3 w-64 max-w-full rounded-full" />
            </div>
            <div className="space-y-4">
              <div className="space-y-2">
                <Skeleton className="h-3 w-24 rounded-full" />
                <Skeleton className="h-12 w-full rounded-2xl" />
              </div>
              <div className="space-y-2">
                <Skeleton className="h-3 w-20 rounded-full" />
                <Skeleton className="h-12 w-full rounded-2xl" />
              </div>
              <Skeleton className="h-12 w-full rounded-full" />
            </div>
          </div>
        </div>
      </AuthLayout>
    );
  }

  if (step.kind === 'otp') {
    return (
      <AuthLayout>
        <OtpStep
          key={step.challengeId}
          challengeId={step.challengeId}
          email={step.email}
          onBack={() => {
            setError(null);
            setStep({ kind: 'credentials' });
          }}
          onAuthenticated={enterApp}
        />
      </AuthLayout>
    );
  }

  return (
    <AuthLayout>
      <AuthHeading
        title="Sign in"
        description="Owner account. New devices verify by email."
      />

      {notice && !error ? (
        <Alert tone="success" className="mb-5">
          {notice}
        </Alert>
      ) : null}

      {error ? (
        <Alert tone="error" className="mb-5">
          {error}
        </Alert>
      ) : null}

      <form onSubmit={handleCredentialsSubmit} noValidate className="space-y-5">
        <FormField id="login-email" label="Email address">
          <input
            id="login-email"
            name="email"
            type="email"
            autoComplete="username"
            inputMode="email"
            required
            value={email}
            onChange={(event) => setEmail(event.target.value)}
            className={inputClass}
            placeholder="owner@example.com"
          />
        </FormField>

        <FormField id="login-password" label="Password">
          <input
            id="login-password"
            name="password"
            type="password"
            autoComplete="current-password"
            required
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            className={inputClass}
            placeholder="Your password"
          />
        </FormField>

        <div className="-mt-2 flex justify-end">
          <Link
            to="/forgot-password"
            onClick={() => setAuthNotice(null)}
            className="rounded-sm text-sm font-semibold text-ember underline decoration-ember/30 underline-offset-4 transition-colors hover:text-rose hover:decoration-rose"
          >
            Forgot password?
          </Link>
        </div>

        <Button
          type="submit"
          pending={loginMutation.isPending}
          className="w-full"
          aria-busy={loginMutation.isPending}
        >
          {loginMutation.isPending ? 'Checking…' : 'Continue'}
        </Button>
      </form>

      <p className="mt-8 border-t border-white/10 pt-5 text-xs leading-relaxed text-muted/80">
        Single-owner access. No sign-up.
      </p>
    </AuthLayout>
  );
}

function OtpStep({
  challengeId,
  email,
  onBack,
  onAuthenticated,
}: {
  challengeId: string;
  email: string;
  onBack: () => void;
  onAuthenticated: () => Promise<void>;
}) {
  const [code, setCode] = useState('');
  const [saveDevice, setSaveDevice] = useState(false);
  const [secondsLeft, setSecondsLeft] = useState(60);
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const codeInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    codeInputRef.current?.focus();
  }, []);

  useEffect(() => {
    if (secondsLeft === 0) return undefined;
    const timer = window.setTimeout(() => {
      setSecondsLeft((value) => Math.max(0, value - 1));
    }, 1000);
    return () => window.clearTimeout(timer);
  }, [secondsLeft]);

  const verifyMutation = useMutation({
    mutationFn: (input: { code: string; saveDevice: boolean }) =>
      authApi.verify(challengeId, input.code, input.saveDevice),
  });

  const resendMutation = useMutation({
    mutationFn: () => authApi.resend(challengeId),
  });

  async function handleVerify(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setError(null);
    setStatus(null);

    if (!/^\d{6}$/.test(code)) {
      setError('Enter the 6-digit code from your email.');
      return;
    }

    try {
      await verifyMutation.mutateAsync({ code, saveDevice });
      await onAuthenticated();
    } catch (err) {
      setError(getErrorMessage(err));
    }
  }

  async function handleResend(): Promise<void> {
    setError(null);
    setStatus(null);
    try {
      await resendMutation.mutateAsync();
      setSecondsLeft(60);
      setCode('');
      setStatus('A new code is on its way.');
    } catch (err) {
      if (err instanceof ApiError) {
        const details = err.details as { retryAfterSeconds?: unknown } | undefined;
        if (err.code === 'RATE_LIMITED' && typeof details?.retryAfterSeconds === 'number') {
          setSecondsLeft(Math.max(1, Math.ceil(details.retryAfterSeconds)));
        }
      }
      setError(getErrorMessage(err));
    }
  }

  const resendPending = resendMutation.isPending;

  return (
    <>
      <AuthHeading
        title="Check your email"
        description={
          <>
            Enter the 6-digit code sent to <span className="font-medium text-ink">{email}</span>.
            Expires in 10 minutes.
          </>
        }
      />

      {error ? (
        <Alert tone="error" className="mb-5">
          {error}
        </Alert>
      ) : null}

      {status && !error ? (
        <Alert tone="success" className="mb-5">
          {status}
        </Alert>
      ) : null}

      <form onSubmit={handleVerify} noValidate className="space-y-5">
        <FormField id="otp-code" label="Verification code">
          <input
            ref={codeInputRef}
            id="otp-code"
            name="code"
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9]{6}"
            maxLength={6}
            required
            value={code}
            onChange={(event) => setCode(event.target.value.replace(/\D/g, '').slice(0, 6))}
            className={cx(inputClass, 'text-center text-xl font-medium tracking-[0.5em]')}
            placeholder="······"
          />
        </FormField>

        <div className="rounded-2xl border border-white/10 bg-white/[0.04] px-4 py-3.5">
          <div className="flex items-start gap-3">
            <input
              id="save-device"
              name="saveDevice"
              type="checkbox"
              checked={saveDevice}
              onChange={(event) => setSaveDevice(event.target.checked)}
              aria-describedby="save-device-hint"
              className="mt-0.5 h-5 w-5 shrink-0 rounded border-white/20 accent-[#d91e45]"
            />
            <div className="space-y-1">
              <label htmlFor="save-device" className="block cursor-pointer text-sm font-medium text-ink">
                Save this device
              </label>
              <p id="save-device-hint" className="text-xs leading-relaxed text-muted">
                Skip email codes here for 90 days. Leave unchecked on shared devices.
              </p>
            </div>
          </div>
        </div>

        <Button
          type="submit"
          pending={verifyMutation.isPending}
          className="w-full"
          aria-busy={verifyMutation.isPending}
        >
          {verifyMutation.isPending ? 'Checking code…' : 'Verify and sign in'}
        </Button>
      </form>

      <div className="mt-5 flex flex-wrap items-center justify-between gap-3 text-sm">
        <button
          type="button"
          onClick={onBack}
          className="rounded-sm text-sm font-semibold text-ember underline decoration-ember/30 underline-offset-4 transition-colors hover:text-rose hover:decoration-rose"
        >
          Use a different account
        </button>
        <Button
          variant="secondary"
          size="sm"
          onClick={handleResend}
          pending={resendPending}
          disabled={secondsLeft > 0}
          aria-label={secondsLeft > 0 ? `Resend code in ${secondsLeft} seconds` : 'Resend code'}
        >
          {resendPending
            ? 'Sending…'
            : secondsLeft > 0
              ? `Resend code in ${secondsLeft}s`
              : 'Resend code'}
        </Button>
      </div>
    </>
  );
}
