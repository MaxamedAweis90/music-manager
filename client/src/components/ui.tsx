import type { ComponentProps, ReactNode } from 'react';
import { cx } from '../lib/cx';
import { Spinner } from './icons';

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
type ButtonSize = 'sm' | 'md';

export interface ButtonProps extends ComponentProps<'button'> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  pending?: boolean;
}

const buttonVariants: Record<ButtonVariant, string> = {
  primary:
    'bg-spruce text-white shadow-[0_1px_0_rgba(10,56,52,0.25)] hover:bg-spruce-deep active:bg-spruce-deep',
  secondary: 'border border-line bg-surface text-ink hover:border-spruce/40 hover:bg-spruce-soft/50',
  ghost: 'text-spruce hover:bg-spruce-soft/70',
  danger: 'border border-danger/25 bg-danger-soft/50 text-danger hover:bg-danger-soft',
};

const buttonSizes: Record<ButtonSize, string> = {
  sm: 'min-h-9 rounded-lg px-3 py-1.5 text-xs',
  md: 'min-h-11 rounded-field px-4 py-2.5 text-sm',
};

export function Button({
  variant = 'primary',
  size = 'md',
  pending = false,
  disabled,
  className,
  children,
  ...rest
}: ButtonProps) {
  return (
    <button
      type="button"
      {...rest}
      disabled={disabled || pending}
      className={cx(
        'inline-flex items-center justify-center gap-2 font-medium transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-55',
        buttonVariants[variant],
        buttonSizes[size],
        className,
      )}
    >
      {pending ? <Spinner className="h-4 w-4" /> : null}
      {children}
    </button>
  );
}

export const inputClass =
  'block w-full min-h-11 rounded-field border border-line bg-surface px-3.5 py-2.5 text-[0.95rem] text-ink placeholder:text-muted/65 transition-colors hover:border-spruce/35 focus:border-spruce focus:outline-none focus:ring-2 focus:ring-spruce/15 disabled:opacity-60';

export const actionButtonClass =
  'inline-flex min-h-9 items-center justify-center rounded-lg px-2.5 py-1.5 text-xs font-medium text-spruce transition-colors hover:bg-spruce-soft/60 disabled:cursor-not-allowed disabled:opacity-55';

export const dangerActionButtonClass =
  'inline-flex min-h-9 items-center justify-center rounded-lg px-2.5 py-1.5 text-xs font-medium text-danger transition-colors hover:bg-danger-soft/60 disabled:cursor-not-allowed disabled:opacity-55';

export interface FormFieldProps {
  id: string;
  label: ReactNode;
  hint?: ReactNode;
  error?: string | null;
  className?: string;
  children: ReactNode;
}

export function FormField({ id, label, hint, error, className, children }: FormFieldProps) {
  return (
    <div className={cx('space-y-1.5', className)}>
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={id} className="text-sm font-medium text-ink">
          {label}
        </label>
      </div>
      {children}
      {hint ? (
        <p id={`${id}-hint`} className="text-xs leading-relaxed text-muted">
          {hint}
        </p>
      ) : null}
      {error ? (
        <p id={`${id}-error`} className="text-xs font-medium text-danger">
          {error}
        </p>
      ) : null}
    </div>
  );
}

type AlertTone = 'error' | 'success' | 'info';

const alertTones: Record<AlertTone, string> = {
  error: 'border-danger/30 bg-danger-soft/70 text-[#7c2a1f]',
  success: 'border-spruce/25 bg-spruce-soft/70 text-spruce-deep',
  info: 'border-line bg-surface text-muted',
};

export function Alert({
  tone = 'error',
  children,
  className,
}: {
  tone?: AlertTone;
  children: ReactNode;
  className?: string;
}) {
  return (
    <div
      role={tone === 'error' ? 'alert' : 'status'}
      className={cx('rounded-xl border px-3.5 py-2.5 text-sm leading-relaxed', alertTones[tone], className)}
    >
      {children}
    </div>
  );
}

type BadgeTone = 'signal' | 'spruce' | 'neutral' | 'outline';

const badgeTones: Record<BadgeTone, string> = {
  signal: 'border-signal/30 bg-signal-soft text-[#7a4a12]',
  spruce: 'border-spruce/20 bg-spruce-soft text-spruce-deep',
  neutral: 'border-line bg-mist text-muted',
  outline: 'border-line bg-transparent text-muted',
};

export function Badge({
  tone = 'neutral',
  children,
  className,
}: {
  tone?: BadgeTone;
  children: ReactNode;
  className?: string;
}) {
  return (
    <span
      className={cx(
        'inline-flex items-center rounded-full border px-2 py-0.5 text-[0.7rem] font-medium leading-5',
        badgeTones[tone],
        className,
      )}
    >
      {children}
    </span>
  );
}

export function PageHeader({
  title,
  description,
}: {
  title: string;
  description: string;
}) {
  return (
    <header className="mb-8">
      <h1 className="font-display text-3xl font-semibold leading-tight tracking-[-0.01em] text-ink sm:text-4xl">
        {title}
      </h1>
      <p className="mt-2 max-w-2xl text-sm leading-relaxed text-muted sm:text-base">{description}</p>
    </header>
  );
}
