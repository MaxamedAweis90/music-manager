import { useEffect, useRef, type ReactNode } from 'react';
import { useSmoothScroll } from '../hooks/useSmoothScroll';
import { Button } from './ui';

export interface ConfirmDialogProps {
  open: boolean;
  title: string;
  description: ReactNode;
  confirmLabel: string;
  cancelLabel?: string;
  tone?: 'default' | 'danger';
  pending?: boolean;
  error?: string | null;
  onConfirm: () => void;
  onCancel: () => void;
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel,
  cancelLabel = 'Cancel',
  tone = 'default',
  pending = false,
  error = null,
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const cancelRef = useRef<HTMLButtonElement>(null);
  const dialogRef = useRef<HTMLDivElement>(null);
  const titleId = `confirm-dialog-title-${title.replace(/[^a-z0-9]+/gi, '-').toLowerCase()}`;
  const scrollTo = useSmoothScroll();

  useEffect(() => {
    if (!open) return;
    cancelRef.current?.focus();
    // Scroll dialog into view
    requestAnimationFrame(() => {
      scrollTo(dialogRef.current);
    });
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !pending) {
        event.preventDefault();
        onCancel();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [open, pending, onCancel, scrollTo]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-labelledby={titleId}
        className="uw-glass relative w-full max-w-md overflow-hidden rounded-[1.75rem] bg-[linear-gradient(145deg,rgba(42,10,22,0.97),rgba(12,3,7,0.98))] p-6 shadow-[0_40px_120px_-30px_rgba(0,0,0,0.98)]"
      >
        <div
          aria-hidden="true"
          className={
            tone === 'danger'
              ? 'pointer-events-none absolute -top-20 -right-16 h-48 w-48 rounded-full bg-[radial-gradient(circle,rgba(255,123,110,0.24),transparent_68%)] blur-2xl'
              : 'pointer-events-none absolute -top-20 -right-16 h-48 w-48 rounded-full bg-[radial-gradient(circle,rgba(255,92,130,0.22),transparent_68%)] blur-2xl'
          }
        />
        <h2
          id={titleId}
          className="relative font-display text-xl font-semibold tracking-[-0.025em] text-ink"
        >
          {title}
        </h2>
        <div className="relative mt-2 text-sm leading-relaxed text-muted">{description}</div>
        {error ? (
          <p role="alert" className="relative mt-4 rounded-2xl border border-danger/35 bg-danger/10 px-4 py-3 text-xs text-[#ffc6bf]">
            {error}
          </p>
        ) : null}
        <div className="relative mt-6 flex flex-wrap justify-end gap-2">
          <Button ref={cancelRef} variant="ghost" onClick={onCancel} disabled={pending}>
            {cancelLabel}
          </Button>
          <Button
            variant={tone === 'danger' ? 'danger' : 'primary'}
            onClick={onConfirm}
            pending={pending}
          >
            {confirmLabel}
          </Button>
        </div>
      </div>
    </div>
  );
}
