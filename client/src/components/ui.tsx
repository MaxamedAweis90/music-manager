import type { ComponentProps, ReactNode } from 'react';
import { cx } from '../lib/cx';
import { Skeleton } from './Skeleton';

type ButtonVariant = 'primary' | 'secondary' | 'ghost' | 'danger';
type ButtonSize = 'sm' | 'md';

export interface ButtonProps extends ComponentProps<'button'> {
  variant?: ButtonVariant;
  size?: ButtonSize;
  pending?: boolean;
}

const buttonVariants: Record<ButtonVariant, string> = {
  primary:
    'uw-cta border border-white/15 text-white transition-[filter,transform] duration-150 hover:-translate-y-0.5 active:translate-y-0',
  secondary:
    'border border-white/12 bg-white/[0.06] text-ink hover:border-ember/40 hover:bg-white/[0.1]',
  ghost: 'text-rose-soft hover:bg-white/[0.07] hover:text-ink',
  danger:
    'border border-danger/35 bg-danger/10 text-[#ffbbb4] hover:border-danger/55 hover:bg-danger/20',
};

const buttonSizes: Record<ButtonSize, string> = {
  sm: 'min-h-9 rounded-full px-4 py-1.5 text-xs',
  md: 'min-h-11 rounded-full px-5 py-2.5 text-sm',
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
        'inline-flex items-center justify-center gap-2 font-semibold tracking-[-0.005em] transition-colors duration-150 disabled:cursor-not-allowed disabled:opacity-55 disabled:hover:translate-y-0',
        buttonVariants[variant],
        buttonSizes[size],
        className,
      )}
    >
      {pending ? <Skeleton className="h-3.5 w-3.5 shrink-0 rounded-full" /> : null}
      {children}
    </button>
  );
}

export const inputClass =
  'uw-input block min-h-12 w-full rounded-2xl px-4 py-3 text-[0.95rem] disabled:opacity-60';

export const glassPanelClass = 'uw-glass rounded-panel';

export const actionButtonClass =
  'inline-flex min-h-9 items-center justify-center rounded-full border border-white/10 bg-white/[0.04] px-3.5 py-1.5 text-xs font-semibold text-rose-soft transition-colors hover:border-ember/35 hover:bg-white/[0.08] hover:text-ink disabled:cursor-not-allowed disabled:opacity-55';

export const dangerActionButtonClass =
  'inline-flex min-h-9 items-center justify-center rounded-full border border-danger/25 bg-danger/5 px-3.5 py-1.5 text-xs font-semibold text-[#ffb4ad] transition-colors hover:border-danger/45 hover:bg-danger/15 disabled:cursor-not-allowed disabled:opacity-55';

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
    <div className={cx('space-y-2', className)}>
      <div className="flex items-baseline justify-between gap-3">
        <label htmlFor={id} className="text-sm font-semibold text-rose-soft/95">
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
  error:
    'border-danger/35 bg-danger/10 text-[#ffc6bf] shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]',
  success:
    'border-success/30 bg-success/10 text-[#c2f8e4] shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]',
  info: 'border-white/12 bg-white/[0.05] text-rose-soft shadow-[inset_0_1px_0_rgba(255,255,255,0.06)]',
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
      className={cx(
        'rounded-2xl border px-4 py-3 text-sm leading-relaxed backdrop-blur-md',
        alertTones[tone],
        className,
      )}
    >
      {children}
    </div>
  );
}

type BadgeTone = 'signal' | 'spruce' | 'neutral' | 'outline';

const badgeTones: Record<BadgeTone, string> = {
  signal: 'border-ember/35 bg-ember/12 text-ember',
  spruce: 'border-rose/35 bg-rose/12 text-rose-soft',
  neutral: 'border-white/10 bg-white/[0.05] text-muted',
  outline: 'border-white/14 bg-transparent text-rose-soft/80',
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
        'inline-flex items-center rounded-full border px-2.5 py-0.5 text-[0.68rem] font-semibold leading-5',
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
    <header className="mb-8 sm:mb-10">
      <h1 className="font-display text-[2.1rem] font-semibold leading-[1.05] tracking-[-0.03em] text-ink sm:text-[2.8rem]">
        {title}
      </h1>
      <span
        aria-hidden="true"
        className="mt-4 block h-px w-20 bg-gradient-to-r from-rose via-crimson to-transparent"
      />
      <p className="mt-4 max-w-2xl text-sm leading-relaxed text-muted sm:text-base">{description}</p>
    </header>
  );
}
