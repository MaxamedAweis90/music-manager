import { useEffect, useRef, useState } from 'react';
import { cx } from '../lib/cx';
import { actionButtonClass, dangerActionButtonClass } from './ui';

export interface ConfirmActionProps {
  label: string;
  confirmLabel: string;
  prompt: string;
  onConfirm: () => void;
  pending?: boolean;
  tone?: 'default' | 'danger';
  triggerAriaLabel?: string;
  confirmAriaLabel?: string;
  cancelAriaLabel?: string;
}

export function ConfirmAction({
  label,
  confirmLabel,
  prompt,
  onConfirm,
  pending = false,
  tone = 'default',
  triggerAriaLabel,
  confirmAriaLabel,
  cancelAriaLabel,
}: ConfirmActionProps) {
  const [armed, setArmed] = useState(false);
  const confirmRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (armed) confirmRef.current?.focus();
  }, [armed]);

  if (!armed) {
    return (
      <button
        type="button"
        onClick={() => setArmed(true)}
        disabled={pending}
        aria-label={triggerAriaLabel}
        className={tone === 'danger' ? dangerActionButtonClass : actionButtonClass}
      >
        {pending ? 'Working…' : label}
      </button>
    );
  }

  return (
    <span
      role="group"
      aria-label={prompt}
      className="inline-flex flex-wrap items-center justify-end gap-1.5"
    >
      <span className="text-xs text-muted">{prompt}</span>
      <button
        ref={confirmRef}
        type="button"
        onClick={() => {
          onConfirm();
          setArmed(false);
        }}
        disabled={pending}
        aria-label={confirmAriaLabel}
        className={cx(
          'inline-flex min-h-9 items-center justify-center rounded-full border border-white/15 px-3.5 py-1.5 text-xs font-semibold text-white transition-[filter] hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-55',
          tone === 'danger'
            ? 'bg-[linear-gradient(135deg,#ff6b6b,#a81f18)] shadow-[0_10px_28px_-12px_rgba(255,107,107,0.7)]'
            : 'uw-cta',
        )}
      >
        {pending ? 'Working…' : confirmLabel}
      </button>
      <button
        type="button"
        onClick={() => setArmed(false)}
        aria-label={cancelAriaLabel}
        className={actionButtonClass}
      >
        Cancel
      </button>
    </span>
  );
}
