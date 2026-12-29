import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react';
import { cx } from '../lib/cx';
import { CloseIcon } from './icons';

export type ToastTone = 'success' | 'error' | 'info';

export interface ToastInput {
  tone?: ToastTone;
  title: string;
  message?: string;
  durationMs?: number;
}

interface Toast extends Required<Omit<ToastInput, 'durationMs'>> {
  id: string;
  durationMs: number;
}

interface ToastContextValue {
  pushToast: (input: ToastInput) => string;
  dismissToast: (id: string) => void;
}

const ToastContext = createContext<ToastContextValue | null>(null);

const toneStyles: Record<ToastTone, { accent: string; badge: string; label: string }> = {
  success: {
    accent: 'border-success/35',
    badge: 'bg-success/15 text-success',
    label: 'Success',
  },
  error: {
    accent: 'border-danger/40',
    badge: 'bg-danger/15 text-danger',
    label: 'Error',
  },
  info: {
    accent: 'border-ember/35',
    badge: 'bg-ember/12 text-ember',
    label: 'Notice',
  },
};

function ToastCard({ toast, onDismiss }: { toast: Toast; onDismiss: (id: string) => void }) {
  useEffect(() => {
    const timer = window.setTimeout(() => onDismiss(toast.id), toast.durationMs);
    return () => window.clearTimeout(timer);
  }, [toast.id, toast.durationMs, onDismiss]);

  const tone = toneStyles[toast.tone];
  return (
    <div
      role={toast.tone === 'error' ? 'alert' : 'status'}
      className={cx(
        'uw-rise pointer-events-auto relative overflow-hidden rounded-2xl border bg-[linear-gradient(145deg,rgba(40,12,22,0.96),rgba(12,3,7,0.97))] p-4 pr-11 text-sm shadow-[0_24px_70px_-22px_rgba(0,0,0,0.95),inset_0_1px_0_rgba(255,255,255,0.12)] backdrop-blur-2xl',
        tone.accent,
      )}
    >
      <div className="flex items-start gap-3">
        <span
          className={cx(
            'mt-0.5 inline-flex shrink-0 items-center rounded-full px-2 py-0.5 text-[0.62rem] font-bold uppercase tracking-[0.12em]',
            tone.badge,
          )}
        >
          {tone.label}
        </span>
        <div className="min-w-0">
          <p className="font-semibold leading-snug text-ink">{toast.title}</p>
          {toast.message ? (
            <p className="mt-1 text-xs leading-relaxed text-muted">{toast.message}</p>
          ) : null}
        </div>
      </div>
      <button
        type="button"
        onClick={() => onDismiss(toast.id)}
        aria-label={`Dismiss ${toast.title}`}
        className="absolute top-3 right-3 inline-flex h-7 w-7 items-center justify-center rounded-full text-muted transition-colors hover:bg-white/10 hover:text-ink"
      >
        <CloseIcon className="h-3.5 w-3.5" />
      </button>
    </div>
  );
}

export function ToastProvider({ children }: { children: ReactNode }) {
  const [toasts, setToasts] = useState<Toast[]>([]);
  const nextId = useRef(1);

  const dismissToast = useCallback((id: string) => {
    setToasts((current) => current.filter((toast) => toast.id !== id));
  }, []);

  const pushToast = useCallback((input: ToastInput) => {
    const id = `toast-${nextId.current++}`;
    const toast: Toast = {
      id,
      tone: input.tone ?? 'info',
      title: input.title,
      message: input.message ?? '',
      durationMs: input.durationMs ?? (input.tone === 'error' ? 10_000 : 6_000),
    };
    setToasts((current) => [...current.slice(-3), toast]);
    return id;
  }, []);

  const value = useMemo(() => ({ pushToast, dismissToast }), [dismissToast, pushToast]);

  return (
    <ToastContext.Provider value={value}>
      {children}
      <div
        aria-label="Notifications"
        className="pointer-events-none fixed top-4 right-4 z-[70] flex w-[min(24rem,calc(100vw-2rem))] flex-col gap-2"
      >
        {toasts.map((toast) => (
          <ToastCard key={toast.id} toast={toast} onDismiss={dismissToast} />
        ))}
      </div>
    </ToastContext.Provider>
  );
}

export function useToasts(): ToastContextValue {
  const context = useContext(ToastContext);
  if (!context) {
    throw new Error('useToasts must be used inside a ToastProvider');
  }
  return context;
}
