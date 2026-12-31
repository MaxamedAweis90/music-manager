import { useQueryClient } from '@tanstack/react-query';
import { useEffect, useRef, useState } from 'react';
import type { CategoryDTO } from '../../api/categories';
import {
  tracksApi,
  trackKeys,
  type StorageAction,
  type TrackDTO,
} from '../../api/tracks';
import { useJobStream } from '../../hooks/useJobStream';
import { cx } from '../../lib/cx';
import { getErrorMessage, isUnauthenticatedError } from '../../lib/errors';
import { formatDuration } from '../../lib/format';
import { enqueue, playTrack, type PlayerTrack } from '../../lib/player';
import { availableStorageActions, STORAGE_ACTION_INFO } from '../../lib/storage';
import { CategoryPicker } from '../categories/CategoryPicker';
import { ConfirmDialog } from '../ConfirmDialog';
import { MoreIcon, PlayIcon } from '../icons';
import { Skeleton } from '../Skeleton';
import { useToasts } from '../ToastProvider';
import { StorageStateBadge } from './StorageStateBadge';
import { TrackCover } from './TrackCover';

export type LibraryView = 'list' | 'grid';

const menuItemClass =
  'flex w-full items-center gap-2 rounded-lg px-3 py-2 text-left text-xs font-semibold text-rose-soft transition-colors hover:bg-white/[0.08] hover:text-ink disabled:cursor-not-allowed disabled:opacity-50';

export function toPlayerTrack(track: TrackDTO): PlayerTrack {
  return {
    id: track.id,
    title: track.title,
    artist: track.artist,
    ...(track.album ? { album: track.album } : {}),
    ...(track.hasCover ? { coverUrl: tracksApi.coverUrl(track.id) } : {}),
    ...(track.durationSec > 0 ? { durationSec: track.durationSec } : {}),
  };
}

export function TrackCard({
  track,
  allTracks,
  categories = [],
  view,
  highlighted = false,
  selected = false,
  selectionActive = false,
  selectionDisabled = false,
  onSelectChange,
}: {
  track: TrackDTO;
  allTracks: TrackDTO[];
  categories?: CategoryDTO[];
  view: LibraryView;
  highlighted?: boolean;
  selected?: boolean;
  selectionActive?: boolean;
  selectionDisabled?: boolean;
  onSelectChange?: (selected: boolean) => void;
}) {
  const queryClient = useQueryClient();
  const { pushToast } = useToasts();
  const [requestingAction, setRequestingAction] = useState<StorageAction | null>(null);
  const [activeAction, setActiveAction] = useState<StorageAction | null>(null);
  const [activeJobId, setActiveJobId] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [deleteOpen, setDeleteOpen] = useState(false);
  const [deletePending, setDeletePending] = useState(false);
  const [deleteError, setDeleteError] = useState<string | null>(null);
  const [categoryPickerOpen, setCategoryPickerOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!menuOpen) return;
    function handlePointerDown(event: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') setMenuOpen(false);
    }
    document.addEventListener('mousedown', handlePointerDown);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('mousedown', handlePointerDown);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [menuOpen]);

  const job = useJobStream(activeJobId, {
    onCompleted() {
      void queryClient.invalidateQueries({ queryKey: trackKeys.all });
      if (activeAction) {
        const info = STORAGE_ACTION_INFO[activeAction];
        const message =
          activeAction === 'push'
            ? `“${track.title}” now has a verified GridFS copy.`
            : activeAction === 'pull'
              ? `“${track.title}” is now available on local disk.`
              : `“${track.title}” was verified in GridFS and removed from local disk.`;
        pushToast({
          tone: 'success',
          title: info.successTitle,
          message,
        });
      }
      setActiveJobId(null);
      setActiveAction(null);
    },
    onFailed(event) {
      void queryClient.invalidateQueries({ queryKey: trackKeys.all });
      const message = event.error?.message ?? 'The storage job failed.';
      setActionError(message);
      pushToast({
        tone: 'error',
        title: activeAction ? `${STORAGE_ACTION_INFO[activeAction].label} failed` : 'Storage job failed',
        message,
      });
      setActiveJobId(null);
      setActiveAction(null);
    },
    onError(error) {
      if (isUnauthenticatedError(error)) return;
      const message = getErrorMessage(error);
      setActionError(message);
      pushToast({ tone: 'error', title: 'Storage job lost', message });
      setActiveJobId(null);
      setActiveAction(null);
    },
  });

  const busy = requestingAction !== null || activeJobId !== null;
  const actions = availableStorageActions(track.storageState);

  function handlePlay(): void {
    playTrack(toPlayerTrack(track), { queue: allTracks.map(toPlayerTrack) });
  }

  async function handleStorageAction(action: StorageAction): Promise<void> {
    setActionError(null);
    setRequestingAction(action);
    try {
      const { jobId } = await tracksApi.storageAction(track.id, action);
      setActiveAction(action);
      setActiveJobId(jobId);
    } catch (error) {
      const message = getErrorMessage(error);
      setActionError(message);
      if (!isUnauthenticatedError(error)) {
        pushToast({
          tone: 'error',
          title: `${STORAGE_ACTION_INFO[action].label} failed`,
          message,
        });
      }
    } finally {
      setRequestingAction(null);
    }
  }

  async function handleDeleteConfirm(): Promise<void> {
    setDeletePending(true);
    setDeleteError(null);
    try {
      await tracksApi.remove(track.id);
      queryClient.removeQueries({ queryKey: trackKeys.detail(track.id), exact: true });
      void queryClient.invalidateQueries({ queryKey: trackKeys.all });
      void queryClient.invalidateQueries({ queryKey: ['search'] });
      pushToast({
        tone: 'success',
        title: 'Track deleted',
        message: `“${track.title}” and its stored files were removed.`,
      });
      setDeleteOpen(false);
    } catch (error) {
      const message = getErrorMessage(error);
      setDeleteError(message);
      if (!isUnauthenticatedError(error)) {
        pushToast({ tone: 'error', title: 'Delete failed', message });
      }
    } finally {
      setDeletePending(false);
    }
  }

  const selectedCategories = categories.filter((category) =>
    track.categoryIds.includes(category.id),
  );

  const categoryChips =
    selectedCategories.length > 0 ? (
      <div className="mt-1 flex flex-wrap items-center gap-x-2.5 gap-y-0.5 text-[0.66rem] font-medium text-muted/80">
        {selectedCategories.map((category) => (
          <span key={category.id} className="inline-flex items-center gap-1">
            <span
              aria-hidden="true"
              className="h-1.5 w-1.5 rounded-full"
              style={{ backgroundColor: category.color ?? '#ff5c82' }}
            />
            {category.name}
          </span>
        ))}
      </div>
    ) : null;

  const categoryPicker = categoryPickerOpen ? (
    <CategoryPicker
      trackId={track.id}
      trackTitle={track.title}
      categories={categories}
      initialCategoryIds={track.categoryIds}
      onClose={() => setCategoryPickerOpen(false)}
    />
  ) : null;

  const optionsMenu = (
    <div ref={menuRef} className="relative shrink-0">
      <button
        type="button"
        onClick={() => setMenuOpen((open) => !open)}
        aria-haspopup="menu"
        aria-expanded={menuOpen}
        aria-label={`Options for ${track.title}`}
        title="Track options"
        className="inline-flex h-9 w-9 items-center justify-center rounded-full text-muted transition-colors hover:bg-white/[0.07] hover:text-ink"
      >
        <MoreIcon className="h-5 w-5" />
      </button>
      {menuOpen ? (
        <div
          role="menu"
          aria-label={`Options for ${track.title}`}
          className="absolute top-full right-0 z-30 mt-1 w-48 rounded-xl border border-white/10 bg-[#1b0810] p-1.5 shadow-[0_18px_50px_-16px_rgba(0,0,0,0.95)]"
        >
          <button
            type="button"
            role="menuitem"
            className={menuItemClass}
            onClick={() => {
              setMenuOpen(false);
              enqueue(toPlayerTrack(track));
            }}
          >
            Add to queue
          </button>
          <button
            type="button"
            role="menuitem"
            disabled={busy}
            aria-label={`Edit categories for ${track.title}`}
            className={menuItemClass}
            onClick={() => {
              setMenuOpen(false);
              setCategoryPickerOpen(true);
            }}
          >
            Edit categories
          </button>
          {actions.map((action) => {
            const info = STORAGE_ACTION_INFO[action];
            return (
              <button
                key={action}
                type="button"
                role="menuitem"
                disabled={busy}
                title={info.title}
                aria-label={`${info.label} “${track.title}”`}
                className={menuItemClass}
                onClick={() => {
                  setMenuOpen(false);
                  void handleStorageAction(action);
                }}
              >
                {requestingAction === action ? (
                  <Skeleton className="h-3 w-3 shrink-0 rounded-full" />
                ) : null}
                {info.label}
              </button>
            );
          })}
          <div className="my-1 h-px bg-white/[0.07]" />
          <button
            type="button"
            role="menuitem"
            disabled={busy}
            aria-label={`Delete “${track.title}”`}
            className={cx(menuItemClass, 'text-[#ffb4ad] hover:text-[#ffd0cb]')}
            onClick={() => {
              setMenuOpen(false);
              setDeleteError(null);
              setDeleteOpen(true);
            }}
          >
            Delete
          </button>
        </div>
      ) : null}
    </div>
  );

  const checklistVisible = selectionActive || selected;
  const selectControl = onSelectChange ? (
    <span
      className={cx(
        'inline-flex shrink-0 transition-opacity duration-150',
        checklistVisible
          ? 'opacity-100'
          : 'opacity-0 group-hover:opacity-100 group-focus-within:opacity-100',
      )}
    >
      <input
        type="checkbox"
        checked={selected}
        onChange={(event) => onSelectChange(event.target.checked)}
        disabled={selectionDisabled}
        aria-label={`Select ${track.title}`}
        title={selected ? 'Deselect track' : 'Select track'}
        className="h-4 w-4 shrink-0 cursor-pointer accent-ember disabled:cursor-not-allowed disabled:opacity-50"
      />
    </span>
  ) : null;

  const progressStatus =
    activeJobId && activeAction ? (
      <span
        role="status"
        className="mt-1 inline-flex items-center gap-1.5 text-[0.68rem] font-medium text-ember"
      >
        <Skeleton className="h-2.5 w-2.5 shrink-0 rounded-full" />
        {STORAGE_ACTION_INFO[activeAction].busyLabel} {job.progress}%
      </span>
    ) : null;

  const deleteDialog = (
    <ConfirmDialog
      open={deleteOpen}
      title={`Delete “${track.title}”?`}
      description={
        <>
          This removes the track from your library and deletes its audio and cover copies
          from local storage and MongoDB GridFS. This cannot be undone.
        </>
      }
      confirmLabel="Delete track"
      tone="danger"
      pending={deletePending}
      error={deleteError}
      onConfirm={() => void handleDeleteConfirm()}
      onCancel={() => {
        if (!deletePending) setDeleteOpen(false);
      }}
    />
  );

  if (view === 'grid') {
    return (
      <li
        data-track-id={track.id}
        className={cx(
          'group relative flex min-w-0 flex-col rounded-[1.35rem] border bg-white/[0.03] p-3 transition-colors',
          selected
            ? 'border-ember/55 bg-ember/[0.07]'
            : highlighted
              ? 'border-ember/40 bg-ember/[0.05]'
              : 'border-white/10 hover:border-rose/25',
        )}
      >
        <div className="relative">
          {selectControl ? (
            <span className="absolute top-2.5 left-2.5 z-10 inline-flex h-7 w-7 items-center justify-center rounded-full border border-white/20 bg-black/55 backdrop-blur">
              {selectControl}
            </span>
          ) : null}
          <TrackCover track={track} className="aspect-square w-full rounded-[1.1rem]" />
          <button
            type="button"
            onClick={handlePlay}
            aria-label={`Play ${track.title}`}
            title="Play"
            className="absolute right-3 bottom-3 inline-flex h-10 w-10 items-center justify-center rounded-full border border-white/20 bg-rose/20 text-ink backdrop-blur transition-colors hover:bg-rose/35"
          >
            <PlayIcon className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-2.5 min-w-0 flex-1 px-0.5">
          <div className="flex items-start justify-between gap-1">
            <h3 className="line-clamp-2 min-w-0 font-display text-[0.95rem] font-semibold leading-snug tracking-[-0.02em] text-ink">
              {track.title}
            </h3>
            {optionsMenu}
          </div>
          <p className="truncate text-xs text-muted">
            {track.artist}
            {track.album ? ` · ${track.album}` : ''}
          </p>
          <div className="mt-1.5 flex flex-wrap items-center gap-2">
            <StorageStateBadge state={track.storageState} />
            {track.durationSec > 0 ? (
              <span className="text-[0.68rem] text-muted/70">
                {formatDuration(track.durationSec)}
              </span>
            ) : null}
          </div>
          {categoryChips}
          {progressStatus}
          {actionError ? (
            <p role="alert" className="mt-1.5 text-[0.7rem] leading-snug text-danger">
              {actionError}
            </p>
          ) : null}
        </div>
        {deleteDialog}
        {categoryPicker}
      </li>
    );
  }

  return (
    <li
      data-track-id={track.id}
      className={cx(
        'group rounded-[1.25rem] border bg-white/[0.03] px-3 py-2.5 transition-colors sm:px-3.5 sm:py-3',
        selected
          ? 'border-ember/55 bg-ember/[0.07]'
          : highlighted
            ? 'border-ember/40 bg-ember/[0.05]'
            : 'border-white/10 hover:border-rose/25',
      )}
    >
      <div className="flex items-center gap-3">
        {selectControl}
        <TrackCover track={track} className="h-12 w-12 sm:h-14 sm:w-14" />

        <div className="min-w-0 flex-1">
          <div className="flex min-w-0 items-center gap-2">
            <h3 className="min-w-0 truncate font-display text-[0.95rem] font-semibold tracking-[-0.02em] text-ink">
              {track.title}
            </h3>
            <StorageStateBadge state={track.storageState} className="shrink-0" />
          </div>
          <p className="mt-0.5 truncate text-xs text-muted">
            {track.artist}
            {track.album ? ` · ${track.album}` : ''}
            {track.durationSec > 0 ? ` · ${formatDuration(track.durationSec)}` : ''}
          </p>
          {categoryChips}
          {progressStatus}
          {actionError ? (
            <p role="alert" className="mt-1 text-[0.68rem] leading-snug text-danger">
              {actionError}
            </p>
          ) : null}
        </div>

        <div className="flex shrink-0 items-center gap-1">
          {optionsMenu}
          <button
            type="button"
            onClick={handlePlay}
            aria-label={`Play ${track.title}`}
            title="Play"
            className="inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-white/15 bg-rose/15 text-rose-soft transition-colors hover:bg-rose/25 hover:text-ink"
          >
            <PlayIcon className="h-4 w-4" />
          </button>
        </div>
      </div>
      {deleteDialog}
      {categoryPicker}
    </li>
  );
}
