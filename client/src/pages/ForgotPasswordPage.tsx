import { useMutation } from '@tanstack/react-query';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { authApi } from '../api/auth';
import { AuthHeading, AuthLayout } from '../components/AuthLayout';
import { Alert, Button, FormField, inputClass } from '../components/ui';
import { cx } from '../lib/cx';
import { getErrorMessage } from '../lib/errors';
import {
  MAX_PASSWORD_LENGTH,
  MIN_PASSWORD_LENGTH,
  passwordPolicyMessage,
  resetPasswordValidation,
} from '../lib/password';

export default function ForgotPasswordPage() {
  const navigate = useNavigate();
  const [step, setStep] = useState<'request' | 'reset'>('request');
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState<string | null>(null);
  const codeInputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (step === 'reset') {
      codeInputRef.current?.focus();
    }
  }, [step]);

  const requestMutation = useMutation({
    mutationFn: (value: string) => authApi.forgotPassword(value),
  });

  const resetMutation = useMutation({
    mutationFn: (input: { email: string; code: string; newPassword: string }) =>
      authApi.resetPassword(input.email, input.code, input.newPassword),
  });

  async function handleRequest(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setError(null);
    setStatus(null);

    const trimmed = email.trim();
    if (!trimmed || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      setError('Enter a valid email address.');
      return;
    }

    try {
      await requestMutation.mutateAsync(trimmed);
      setEmail(trimmed);
      setCode('');
      setNewPassword('');
      setConfirmPassword('');
      setStep('reset');
      setStatus(
        'If that address belongs to the owner account, a 6-digit reset code is on its way.',
      );
    } catch (err) {
      setError(getErrorMessage(err));
    }
  }

  async function handleReset(event: FormEvent<HTMLFormElement>): Promise<void> {
    event.preventDefault();
    setError(null);
    setStatus(null);

    const validation = resetPasswordValidation(code, newPassword, confirmPassword);
    if (validation) {
      setError(validation);
      return;
    }

    try {
      await resetMutation.mutateAsync({ email, code, newPassword });
      navigate('/login', { replace: true, state: { reset: true } });
    } catch (err) {
      setError(getErrorMessage(err));
    }
  }

  const passwordHint = passwordPolicyMessage(newPassword);
  const confirmHint =
    newPassword.length > 0 && passwordPolicyMessage(newPassword) === null && confirmPassword === ''
      ? `Enter the same password again.`
      : null;

  return (
    <AuthLayout>
      <AuthHeading
        title="Reset your password"
        description="Request a 6-digit reset code by email."
      />

      {status && !error ? (
        <Alert tone="info" className="mb-5">
          {status}
        </Alert>
      ) : null}

      {error ? (
        <Alert tone="error" className="mb-5">
          {error}
        </Alert>
      ) : null}

      {step === 'request' ? (
        <form onSubmit={handleRequest} noValidate className="space-y-5">
          <FormField id="forgot-email" label="Email address">
            <input
              id="forgot-email"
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

          <Button
            type="submit"
            pending={requestMutation.isPending}
            className="w-full"
            aria-busy={requestMutation.isPending}
          >
            {requestMutation.isPending ? 'Sending…' : 'Send reset code'}
          </Button>

          <div className="text-center text-sm">
            <Link
              to="/login"
              className="rounded-sm font-semibold text-ember underline decoration-ember/30 underline-offset-4 transition-colors hover:text-rose hover:decoration-rose"
            >
              Back to sign in
            </Link>
          </div>
        </form>
      ) : (
        <form onSubmit={handleReset} noValidate className="space-y-5">
          <p className="rounded-2xl border border-white/10 bg-white/[0.04] px-4 py-3.5 text-sm text-muted">
            Code sent to <span className="font-medium text-ink">{email}</span>. Expires in 10
            minutes.
          </p>

          <FormField id="reset-code" label="Reset code">
            <input
              ref={codeInputRef}
              id="reset-code"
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

          <FormField
            id="reset-new-password"
            label="New password"
            hint={
              passwordHint && newPassword.length > 0
                ? passwordHint
                : `Use ${MIN_PASSWORD_LENGTH} to ${MAX_PASSWORD_LENGTH} characters.`
            }
          >
            <input
              id="reset-new-password"
              name="newPassword"
              type="password"
              autoComplete="new-password"
              required
              minLength={MIN_PASSWORD_LENGTH}
              maxLength={MAX_PASSWORD_LENGTH}
              value={newPassword}
              onChange={(event) => setNewPassword(event.target.value)}
              className={inputClass}
              aria-invalid={Boolean(passwordHint && newPassword.length > 0)}
            />
          </FormField>

          <FormField
            id="reset-confirm-password"
            label="Confirm new password"
            hint={confirmHint ?? undefined}
          >
            <input
              id="reset-confirm-password"
              name="confirmPassword"
              type="password"
              autoComplete="new-password"
              required
              minLength={MIN_PASSWORD_LENGTH}
              maxLength={MAX_PASSWORD_LENGTH}
              value={confirmPassword}
              onChange={(event) => setConfirmPassword(event.target.value)}
              className={inputClass}
              aria-invalid={confirmPassword.length > 0 && confirmPassword !== newPassword}
            />
          </FormField>

          <Button
            type="submit"
            pending={resetMutation.isPending}
            className="w-full"
            aria-busy={resetMutation.isPending}
          >
            {resetMutation.isPending ? 'Updating password…' : 'Reset password'}
          </Button>

          <div className="flex flex-wrap items-center justify-between gap-3 text-sm">
            <button
              type="button"
              onClick={() => {
                setError(null);
                setStatus(null);
                setStep('request');
              }}
              className="rounded-sm font-semibold text-ember underline decoration-ember/30 underline-offset-4 transition-colors hover:text-rose hover:decoration-rose"
            >
              Use a different email
            </button>
            <Link
              to="/login"
              className="font-medium text-muted underline decoration-white/20 underline-offset-4 transition-colors hover:text-ink"
            >
              Back to sign in
            </Link>
          </div>
        </form>
      )}
    </AuthLayout>
  );
}
