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
          'inline-flex min-h-9 items-center justify-center rounded-lg px-2.5 py-1.5 text-xs font-medium transition-colors disabled:cursor-not-allowed disabled:opacity-55',
          tone === 'danger'
            ? 'bg-danger text-white hover:bg-[#8f3124]'
            : 'bg-spruce text-white hover:bg-spruce-deep',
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
