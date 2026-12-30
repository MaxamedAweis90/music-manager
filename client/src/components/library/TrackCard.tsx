import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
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
import { formatDuration, formatFileSize } from '../../lib/format';
import { enqueue, playTrack, type PlayerTrack } from '../../lib/player';
import { availableStorageActions, STORAGE_ACTION_INFO, STORAGE_STATE_INFO } from '../../lib/storage';
import { CategoryPicker } from '../categories/CategoryPicker';
import { ConfirmDialog } from '../ConfirmDialog';
import { PlayIcon, QueueIcon, Spinner, TrashIcon } from '../icons';
import { useToasts } from '../ToastProvider';
import { actionButtonClass, Button } from '../ui';
import { StorageStateBadge } from './StorageStateBadge';
import { TrackCover } from './TrackCover';

export type LibraryView = 'list' | 'grid';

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

function trackMeta(track: TrackDTO): string {
  const parts: string[] = [track.format.toUpperCase()];
  if (track.bitrateKbps) parts.push(`${track.bitrateKbps} kbps`);
  if (track.durationSec > 0) parts.push(formatDuration(track.durationSec));
  if (track.sizeBytes > 0) parts.push(formatFileSize(track.sizeBytes));
  return parts.join(' · ');
}

export function TrackCard({
  track,
  allTracks,
  categories = [],
  view,
  highlighted = false,
  selected = false,
  selectionDisabled = false,
  onSelectChange,
}: {
  track: TrackDTO;
  allTracks: TrackDTO[];
  categories?: CategoryDTO[];
  view: LibraryView;
  highlighted?: boolean;
  selected?: boolean;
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
      <div className="mt-1.5 flex flex-wrap gap-1.5">
        {selectedCategories.map((category) => (
          <span
            key={category.id}
            className="inline-flex items-center gap-1.5 rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-0.5 text-[0.68rem] font-semibold text-rose-soft/85"
          >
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

  const actionButtons = (
    <>
      <button
        type="button"
        onClick={() => setCategoryPickerOpen(true)}
        disabled={busy}
        aria-label={`Edit categories for ${track.title}`}
        title="Edit categories"
        className={actionButtonClass}
      >
        Categories
      </button>
      {actions.map((action) => {
        const info = STORAGE_ACTION_INFO[action];
        return (
          <Button
            key={action}
            type="button"
            size="sm"
            variant="secondary"
            pending={requestingAction === action}
            disabled={busy}
            title={info.title}
            aria-label={`${info.label} “${track.title}”`}
            onClick={() => void handleStorageAction(action)}
          >
            {info.label}
          </Button>
        );
      })}
      <button
        type="button"
        onClick={() => {
          setDeleteError(null);
          setDeleteOpen(true);
        }}
        disabled={busy}
        aria-label={`Delete “${track.title}”`}
        title="Delete track and stored files"
        className="inline-flex min-h-9 items-center justify-center gap-1.5 rounded-full border border-danger/25 bg-danger/5 px-3.5 py-1.5 text-xs font-semibold text-[#ffb4ad] transition-colors hover:border-danger/45 hover:bg-danger/15 disabled:cursor-not-allowed disabled:opacity-55"
      >
        <TrashIcon className="h-3.5 w-3.5" />
        Delete
      </button>
    </>
  );

  const selectControl = onSelectChange ? (
    <input
      type="checkbox"
      checked={selected}
      onChange={(event) => onSelectChange(event.target.checked)}
      disabled={selectionDisabled}
      aria-label={`Select ${track.title}`}
      title={selected ? 'Deselect track' : 'Select track'}
      className="h-4 w-4 shrink-0 cursor-pointer accent-ember disabled:cursor-not-allowed disabled:opacity-50"
    />
  ) : null;

  const progressStatus =
    activeJobId && activeAction ? (
      <span
        role="status"
        className="inline-flex items-center gap-1.5 text-xs font-medium text-ember"
      >
        <Spinner className="h-3.5 w-3.5" />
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
          'group relative flex min-w-0 flex-col overflow-hidden rounded-[1.65rem] border bg-white/[0.035] p-3 shadow-[0_24px_60px_-34px_rgba(0,0,0,0.95),inset_0_1px_0_rgba(255,255,255,0.08)] transition-colors',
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
          <TrackCover track={track} className="aspect-square w-full rounded-[1.25rem]" />
          <button
            type="button"
            onClick={handlePlay}
            aria-label={`Play ${track.title}`}
            title="Play"
            className="absolute right-3 bottom-3 inline-flex h-11 w-11 items-center justify-center rounded-full border border-white/20 bg-[linear-gradient(135deg,#ff6b8c,#d91e45_58%,#7c0b24)] text-white shadow-[0_12px_30px_-8px_rgba(255,61,105,0.8),inset_0_1px_0_rgba(255,255,255,0.35)] transition-[filter,transform] hover:scale-105 hover:brightness-110"
          >
            <PlayIcon className="h-4 w-4" />
          </button>
        </div>

        <div className="mt-3 min-w-0 flex-1 px-1">
          <div className="flex items-start justify-between gap-2">
            <h3 className="line-clamp-2 font-display text-[0.95rem] font-semibold leading-snug tracking-[-0.02em] text-ink">
              {track.title}
            </h3>
            <StorageStateBadge state={track.storageState} className="mt-0.5 shrink-0" />
          </div>
          <p className="mt-1 truncate text-xs text-muted">
            {track.artist}
            {track.album ? ` · ${track.album}` : ''}
          </p>
          <p className="mt-1.5 text-[0.68rem] text-muted/70">{trackMeta(track)}</p>
          {categoryChips}
        </div>

        <div className="mt-3 flex flex-wrap items-center gap-1.5 border-t border-white/[0.07] px-1 pt-3">
          {progressStatus}
          {actionButtons}
          {actionError ? (
            <p role="alert" className="w-full text-[0.7rem] leading-snug text-danger">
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
        'rounded-[1.55rem] border bg-white/[0.035] p-3.5 shadow-[0_20px_50px_-34px_rgba(0,0,0,0.95),inset_0_1px_0_rgba(255,255,255,0.07)] transition-colors sm:p-4',
        selected
          ? 'border-ember/55 bg-ember/[0.07]'
          : highlighted
            ? 'border-ember/40 bg-ember/[0.05]'
            : 'border-white/10 hover:border-rose/25',
      )}
    >
      <div className="flex items-start gap-3.5 sm:items-center sm:gap-4">
        {selectControl}
        <TrackCover track={track} className="h-16 w-16 sm:h-[4.5rem] sm:w-[4.5rem]" />

        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h3 className="min-w-0 truncate font-display text-[0.98rem] font-semibold tracking-[-0.02em] text-ink">
              {track.title}
            </h3>
            <StorageStateBadge state={track.storageState} />
          </div>
          <p className="mt-1 truncate text-sm text-muted">
            {track.artist}
            {track.album ? ` · ${track.album}` : ''}
          </p>
          <p className="mt-1.5 text-[0.7rem] text-muted/70">{trackMeta(track)}</p>
          <p className="mt-1 text-[0.68rem] text-muted/55">
            {STORAGE_STATE_INFO[track.storageState].description}
          </p>
          {categoryChips}
        </div>

        <button
          type="button"
          onClick={handlePlay}
          aria-label={`Play ${track.title}`}
          title="Play"
          className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-white/18 bg-[linear-gradient(135deg,#ff6b8c,#d91e45_58%,#7c0b24)] text-white shadow-[0_12px_28px_-10px_rgba(255,61,105,0.75),inset_0_1px_0_rgba(255,255,255,0.35)] transition-[filter,transform] hover:scale-105 hover:brightness-110"
        >
          <PlayIcon className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={() => enqueue(toPlayerTrack(track))}
          aria-label={`Add ${track.title} to queue`}
          title="Add to queue"
          className="inline-flex h-11 w-11 shrink-0 items-center justify-center rounded-full border border-white/18 bg-[linear-gradient(135deg,#ff6b8c,#d91e45_58%,#7c0b24)] text-white shadow-[0_12px_28px_-10px_rgba(255,61,105,0.75),inset_0_1px_0_rgba(255,255,255,0.35)] transition-[filter,transform] hover:scale-105 hover:brightness-110"
        >
          <QueueIcon className="h-4 w-4" />
        </button>
      </div>

      <div className="mt-3.5 flex flex-wrap items-center gap-1.5 border-t border-white/[0.07] pt-3">
        {progressStatus}
        {actionButtons}
        {actionError ? (
          <p role="alert" className="w-full text-xs leading-snug text-danger">
            {actionError}
          </p>
        ) : null}
      </div>
      {deleteDialog}
      {categoryPicker}
    </li>
  );
}
