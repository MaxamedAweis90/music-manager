import { useSortable } from '@dnd-kit/sortable';
import { CSS } from '@dnd-kit/utilities';
import type { TrackDTO } from '../../api/tracks';
import { cx } from '../../lib/cx';
import { formatDuration } from '../../lib/format';
import { TrashIcon } from '../icons';
import { TrackCover } from '../library/TrackCover';

export function SortableTrackRow({
  track,
  index,
  total,
  removing,
  onRemove,
  onMove,
}: {
  track: TrackDTO;
  index: number;
  total: number;
  removing: boolean;
  onRemove: (trackId: string) => void;
  onMove: (index: number, delta: number) => void;
}) {
  const {
    attributes,
    listeners,
    setNodeRef,
    transform,
    transition,
    isDragging,
  } = useSortable({ id: track.id });

  return (
    <li
      ref={setNodeRef}
      data-playlist-track-id={track.id}
      style={{
        transform: CSS.Transform.toString(transform),
        transition,
      }}
      className={cx(
        'flex items-center gap-3 rounded-[1.35rem] border bg-white/[0.035] p-2.5 shadow-[0_18px_46px_-34px_rgba(0,0,0,0.95)] transition-colors sm:p-3',
        isDragging
          ? 'z-10 border-ember/50 bg-[#24101a] shadow-[0_24px_60px_-20px_rgba(255,92,130,0.55)]'
          : 'border-white/10',
      )}
    >
      <button
        type="button"
        {...attributes}
        {...listeners}
        aria-label={`Drag ${track.title} to reorder`}
        title="Drag to reorder"
        className="inline-flex h-10 w-8 shrink-0 cursor-grab touch-none items-center justify-center rounded-xl border border-white/10 bg-white/[0.04] text-muted transition-colors hover:border-ember/35 hover:text-ink active:cursor-grabbing"
      >
        <svg viewBox="0 0 16 24" className="h-5 w-4" aria-hidden="true" fill="currentColor">
          <circle cx="5" cy="5" r="1.6" />
          <circle cx="11" cy="5" r="1.6" />
          <circle cx="5" cy="12" r="1.6" />
          <circle cx="11" cy="12" r="1.6" />
          <circle cx="5" cy="19" r="1.6" />
          <circle cx="11" cy="19" r="1.6" />
        </svg>
      </button>

      <TrackCover track={track} className="h-12 w-12 rounded-[0.9rem]" />

      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold text-ink">{track.title}</p>
        <p className="truncate text-xs text-muted">
          {track.artist || 'Unknown artist'}
          {track.album ? ` · ${track.album}` : ''}
          {track.durationSec > 0 ? ` · ${formatDuration(track.durationSec)}` : ''}
        </p>
      </div>

      <div className="flex shrink-0 items-center gap-1">
        <button
          type="button"
          onClick={() => onMove(index, -1)}
          disabled={index === 0}
          aria-label={`Move ${track.title} up`}
          title="Move up"
          className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-white/10 bg-white/[0.04] text-xs text-muted transition-colors hover:border-ember/40 hover:text-ink disabled:cursor-not-allowed disabled:opacity-35"
        >
          ↑
        </button>
        <button
          type="button"
          onClick={() => onMove(index, 1)}
          disabled={index === total - 1}
          aria-label={`Move ${track.title} down`}
          title="Move down"
          className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-white/10 bg-white/[0.04] text-xs text-muted transition-colors hover:border-ember/40 hover:text-ink disabled:cursor-not-allowed disabled:opacity-35"
        >
          ↓
        </button>
        <button
          type="button"
          onClick={() => onRemove(track.id)}
          disabled={removing}
          aria-label={`Remove ${track.title} from playlist`}
          title="Remove from playlist"
          className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-danger/25 bg-danger/5 text-[#ffb4ad] transition-colors hover:border-danger/45 hover:bg-danger/15 disabled:cursor-not-allowed disabled:opacity-50"
        >
          <TrashIcon className="h-3.5 w-3.5" />
        </button>
      </div>
    </li>
  );
}
