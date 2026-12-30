import { useEffect } from 'react';
import { usePlayerStore } from '../lib/player';
import { cx } from '../lib/cx';
import { TrackDisc } from './TrackDisc';

export function QueueDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { queue, currentIndex } = usePlayerStore();
  const currentTrackId = queue[currentIndex]?.id ?? null;

  useEffect(() => {
    if (!open) return;
    function handleKeyDown(event: KeyboardEvent): void {
      if (event.key === 'Escape') {
        event.preventDefault();
        onClose();
      }
    }
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open, onClose]);

  if (!open) return null;

  return (
    <div className="fixed inset-0 z-50 flex justify-end">
      <aside
        role="dialog"
        aria-modal="true"
        aria-label="Queue"
        className="uw-rise relative flex h-full w-full max-w-md flex-col gap-4 border-l border-white/10 bg-[#12050d]/95 p-6 shadow-[-30px_0_90px_-30px_rgba(0,0,0,0.95)] backdrop-blur-2xl"
      >
        <header className="flex items-center justify-between gap-3">
          <div>
            <h2 className="font-display text-xl font-semibold tracking-[-0.02em] text-ink">
              Queue
            </h2>
            <p className="mt-1 text-xs text-muted">
              {queue.length} track{queue.length === 1 ? '' : 's'} queued
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close queue"
            title="Close queue"
            className="inline-flex h-10 w-10 items-center justify-center rounded-full border border-white/12 bg-white/[0.05] text-rose-soft transition-colors hover:border-ember/40 hover:text-ink"
          >
            ✕
          </button>
        </header>

        {queue.length > 0 ? (
          <button
            type="button"
            onClick={() => usePlayerStore.getState().clearQueue()}
            aria-label="Clear queue"
            className="inline-flex min-h-9 items-center justify-center rounded-full border border-danger/25 bg-danger/5 px-4 py-1.5 text-xs font-semibold text-[#ffb4ad] transition-colors hover:border-danger/45 hover:bg-danger/15"
          >
            Clear queue
          </button>
        ) : null}

        <ul className="flex-1 space-y-2 overflow-y-auto pr-1">
          {queue.map((item, index) => {
            const isCurrent = item.id === currentTrackId;
            return (
              <li
                key={item.id}
                className={cx(
                  'flex items-center gap-3 rounded-2xl border p-2.5',
                  isCurrent
                    ? 'border-rose/45 bg-white/[0.07]'
                    : 'border-white/8 bg-white/[0.02]',
                )}
              >
                <TrackDisc track={item} className="h-10 w-10" />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-semibold text-ink">{item.title}</p>
                  <p className="truncate text-xs text-muted">{item.artist}</p>
                </div>
                <div className="flex shrink-0 items-center gap-1">
                  <button
                    type="button"
                    onClick={() => usePlayerStore.getState().reorderQueue(index, index - 1)}
                    disabled={index === 0}
                    aria-label={`Move ${item.title} up`}
                    title="Move up"
                    className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-white/10 bg-white/[0.04] text-xs text-muted transition-colors hover:border-ember/40 hover:text-ink disabled:cursor-not-allowed disabled:opacity-35"
                  >
                    ↑
                  </button>
                  <button
                    type="button"
                    onClick={() => usePlayerStore.getState().reorderQueue(index, index + 1)}
                    disabled={index === queue.length - 1}
                    aria-label={`Move ${item.title} down`}
                    title="Move down"
                    className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-white/10 bg-white/[0.04] text-xs text-muted transition-colors hover:border-ember/40 hover:text-ink disabled:cursor-not-allowed disabled:opacity-35"
                  >
                    ↓
                  </button>
                  <button
                    type="button"
                    onClick={() => usePlayerStore.getState().removeFromQueue(item.id)}
                    aria-label={`Remove ${item.title} from queue`}
                    title="Remove from queue"
                    className="inline-flex h-8 w-8 items-center justify-center rounded-full border border-danger/25 bg-danger/5 text-xs text-[#ffb4ad] transition-colors hover:border-danger/45 hover:bg-danger/15"
                  >
                    ✕
                  </button>
                </div>
              </li>
            );
          })}
        </ul>
      </aside>
    </div>
  );
}
