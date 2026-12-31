import { useInfiniteQuery, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMemo, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import { categoriesApi, categoryKeys } from '../api/categories';
import { jobsApi } from '../api/jobs';
import { storageApi, type BulkSyncResult } from '../api/storage';
import {
  tracksApi,
  trackKeys,
  STORAGE_ACTIONS,
  TRACK_SORTS,
  TRACK_SORT_INFO,
  TRACK_STORAGE_STATES,
  type ListTracksParams,
  type StorageAction,
  type TrackSort,
  type TrackStorageState,
} from '../api/tracks';
import { CategoryManager } from '../components/categories/CategoryManager';
import { TrackCard, type LibraryView } from '../components/library/TrackCard';
import { StorageStateBadge } from '../components/library/StorageStateBadge';
import { TrackCover } from '../components/library/TrackCover';
import { GridIcon, ListIcon, SearchIcon } from '../components/icons';
import { Skeleton, TrackListSkeleton } from '../components/Skeleton';
import { useToasts } from '../components/ToastProvider';
import { Alert, Button, inputClass, PageHeader } from '../components/ui';
import { useJobStream } from '../hooks/useJobStream';
import { useDebouncedValue } from '../hooks/useDebouncedValue';
import { cx } from '../lib/cx';
import { getErrorMessage, isUnauthenticatedError } from '../lib/errors';
import { STORAGE_ACTION_INFO, STORAGE_STATE_INFO } from '../lib/storage';

const PAGE_SIZE = 24;
const SEARCH_DEBOUNCE_MS = 250;

type StorageFilter = 'all' | TrackStorageState;

const FILTERS: Array<{ value: StorageFilter; label: string }> = [
  { value: 'all', label: 'All' },
  ...TRACK_STORAGE_STATES.map((state) => ({
    value: state,
    label: STORAGE_STATE_INFO[state].label,
  })),
];

function LibraryEmpty() {
  return (
    <section className="uw-glass relative overflow-hidden rounded-[2rem] p-6 sm:p-8 lg:p-10">
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -right-24 -top-24 h-72 w-72 rounded-full bg-[radial-gradient(circle,rgba(255,92,130,0.22),transparent_68%)] blur-2xl"
      />
      <div className="relative">
        <h2 className="font-display text-2xl font-semibold leading-tight tracking-[-0.035em] text-ink sm:text-[2.1rem]">
          Your library is waiting
        </h2>
        <p className="mt-2.5 max-w-sm text-sm leading-relaxed text-muted">
          Import a track to start collecting.
        </p>
        <Link
          to="/import"
          className="uw-cta mt-6 inline-flex min-h-11 items-center justify-center rounded-full border border-white/15 px-5 py-2.5 text-sm font-semibold text-white transition-[filter,transform] duration-150 hover:-translate-y-0.5 hover:brightness-110 active:translate-y-0"
        >
          Open Import
        </Link>
      </div>
    </section>
  );
}

function TrackSpotlight({
  trackId,
  onDismiss,
}: {
  trackId: string;
  onDismiss: () => void;
}) {
  const query = useQuery({
    queryKey: trackKeys.detail(trackId),
    queryFn: ({ signal }) => tracksApi.get(trackId, signal),
    select: (response) => response.track,
    retry: false,
  });

  if (query.isPending) {
    return (
      <div
        role="status"
        aria-label="Loading imported track"
        className="uw-glass relative overflow-hidden rounded-[1.6rem] p-4 sm:p-5"
      >
        <span className="sr-only">Loading imported track…</span>
        <div aria-hidden="true" className="flex items-start gap-4">
          <Skeleton className="h-16 w-16 shrink-0 rounded-[1.1rem] sm:h-20 sm:w-20" />
          <div className="min-w-0 flex-1 space-y-2.5 py-1">
            <Skeleton className="h-2.5 w-28 rounded-full" />
            <Skeleton className="h-4 w-1/2 rounded-full" />
            <Skeleton className="h-3 w-1/3 rounded-full" />
          </div>
        </div>
      </div>
    );
  }

  if (query.isError || !query.data) return null;
  const track = query.data;

  return (
    <section
      aria-label="New in your library"
      className="uw-rise relative overflow-hidden rounded-[1.6rem] border border-ember/30 bg-[linear-gradient(135deg,rgba(255,181,110,0.1),rgba(255,92,130,0.06)_45%,rgba(255,255,255,0.02))] p-4 shadow-[0_24px_70px_-36px_rgba(255,92,130,0.55),inset_0_1px_0_rgba(255,255,255,0.1)] sm:p-5"
    >
      <div
        aria-hidden="true"
        className="pointer-events-none absolute -top-20 -right-14 h-52 w-52 rounded-full bg-[radial-gradient(circle,rgba(255,181,110,0.24),transparent_68%)] blur-2xl"
      />
      <div className="relative flex items-start gap-4">
        <TrackCover track={track} className="h-16 w-16 sm:h-20 sm:w-20" />
        <div className="min-w-0 flex-1">
          <p className="text-[0.65rem] font-bold uppercase tracking-[0.16em] text-ember">
            New in your library
          </p>
          <div className="mt-1 flex flex-wrap items-center gap-2">
            <h2 className="min-w-0 truncate font-display text-lg font-semibold tracking-[-0.025em] text-ink sm:text-xl">
              {track.title}
            </h2>
            <StorageStateBadge state={track.storageState} />
          </div>
          <p className="mt-1 truncate text-sm text-muted">
            {track.artist}
            {track.album ? ` · ${track.album}` : ''}
          </p>
        </div>
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Dismiss new track spotlight"
          className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full border border-white/12 bg-white/[0.05] text-xs font-semibold text-muted transition-colors hover:border-ember/35 hover:text-ink"
        >
          ✕
        </button>
      </div>
    </section>
  );
}

export default function LibraryPage() {
  const queryClient = useQueryClient();
  const { pushToast } = useToasts();
  const [searchParams, setSearchParams] = useSearchParams();
  const [search, setSearch] = useState('');
  const [storageFilter, setStorageFilter] = useState<StorageFilter>('all');
  const [categoryFilter, setCategoryFilter] = useState<string>('all');
  const [sort, setSort] = useState<TrackSort>('createdAt:desc');
  const [categoryManagerOpen, setCategoryManagerOpen] = useState(false);
  const [view, setView] = useState<LibraryView>('list');
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [bulkRequestPending, setBulkRequestPending] = useState<StorageAction | null>(null);
  const [bulkJobId, setBulkJobId] = useState<string | null>(null);
  const [bulkJobAction, setBulkJobAction] = useState<StorageAction | null>(null);
  const [bulkError, setBulkError] = useState<string | null>(null);
  const [bulkResult, setBulkResult] = useState<BulkSyncResult | null>(null);
  const [bulkResultLoading, setBulkResultLoading] = useState(false);
  const [bulkResultError, setBulkResultError] = useState<string | null>(null);
  const debouncedSearch = useDebouncedValue(search, SEARCH_DEBOUNCE_MS);

  const normalizedSearch = debouncedSearch.trim();
  const highlightedTrackId = searchParams.get('track');

  const categoriesQuery = useQuery({
    queryKey: categoryKeys.list(),
    queryFn: ({ signal }) => categoriesApi.list(signal),
    select: (response) => response.items,
    retry: false,
  });
  const categories = categoriesQuery.data ?? [];

  // A deleted category immediately falls back to the "All categories" lane.
  const activeCategoryId =
    categoryFilter !== 'all' && categories.some((category) => category.id === categoryFilter)
      ? categoryFilter
      : 'all';

  const listParams: ListTracksParams = {
    limit: PAGE_SIZE,
    sort,
    ...(normalizedSearch ? { q: normalizedSearch } : {}),
    ...(storageFilter !== 'all' ? { storageState: storageFilter } : {}),
    ...(activeCategoryId !== 'all' ? { categoryId: activeCategoryId } : {}),
  };

  const query = useInfiniteQuery({
    queryKey: trackKeys.list(listParams),
    queryFn: ({ pageParam, signal }) =>
      tracksApi.list(
        {
          ...listParams,
          ...(pageParam ? { cursor: pageParam } : {}),
        },
        signal,
      ),
    initialPageParam: undefined as string | undefined,
    getNextPageParam: (lastPage) => lastPage.nextCursor ?? undefined,
  });

  const tracks = useMemo(() => {
    const pages = query.data?.pages ?? [];
    const seen = new Set<string>();
    const items = [];
    for (const page of pages) {
      for (const track of page.items) {
        if (seen.has(track.id)) continue;
        seen.add(track.id);
        items.push(track);
      }
    }
    return items;
  }, [query.data]);

  const bulkJob = useJobStream(bulkJobId, {
    onCompleted(event) {
      void queryClient.invalidateQueries({ queryKey: trackKeys.all });
      setSelectedIds(new Set());
      setBulkResultLoading(true);
      setBulkResultError(null);
      void jobsApi
        .get(event.jobId)
        .then(({ job: finished }) => {
          const parsed = (finished.result ?? null) as BulkSyncResult | null;
          if (!parsed) {
            setBulkResultError('The bulk job finished without a result report.');
            return;
          }
          setBulkResult(parsed);
          pushToast({
            tone: parsed.failed > 0 ? 'info' : 'success',
            title: parsed.failed > 0 ? 'Bulk storage finished with failures' : 'Bulk storage complete',
            message: `${parsed.succeeded} of ${parsed.total} track${parsed.total === 1 ? '' : 's'} processed${parsed.failed > 0 ? `, ${parsed.failed} failed` : ''}${parsed.skipped > 0 ? `, ${parsed.skipped} skipped` : ''}.`,
          });
        })
        .catch((error: unknown) => {
          if (isUnauthenticatedError(error)) return;
          setBulkResultError(getErrorMessage(error));
        })
        .finally(() => setBulkResultLoading(false));
    },
    onFailed(event) {
      void queryClient.invalidateQueries({ queryKey: trackKeys.all });
      const message = event.error?.message ?? 'The bulk storage job failed.';
      setBulkError(message);
      pushToast({ tone: 'error', title: 'Bulk storage failed', message });
    },
    onError(error) {
      if (isUnauthenticatedError(error)) return;
      const message = getErrorMessage(error);
      setBulkError(message);
      pushToast({ tone: 'error', title: 'Bulk storage progress lost', message });
    },
  });

  const selectedTrackIds = useMemo(
    () => tracks.filter((track) => selectedIds.has(track.id)).map((track) => track.id),
    [tracks, selectedIds],
  );
  const allLoadedSelected =
    tracks.length > 0 && tracks.every((track) => selectedIds.has(track.id));
  const bulkBusy = bulkJob.isActive || bulkRequestPending !== null;

  function toggleTrackSelection(trackId: string, selected: boolean): void {
    setSelectedIds((previous) => {
      const next = new Set(previous);
      if (selected) next.add(trackId);
      else next.delete(trackId);
      return next;
    });
  }

  function toggleAllLoaded(selected: boolean): void {
    setSelectedIds((previous) => {
      const next = new Set(previous);
      for (const track of tracks) {
        if (selected) next.add(track.id);
        else next.delete(track.id);
      }
      return next;
    });
  }

  async function handleBulkAction(action: StorageAction): Promise<void> {
    if (selectedTrackIds.length === 0) return;
    setBulkError(null);
    setBulkResult(null);
    setBulkResultError(null);
    setBulkRequestPending(action);
    try {
      const { jobId } = await storageApi.bulk({
        action,
        trackIds: selectedTrackIds,
      });
      setBulkJobId(null);
      setBulkJobAction(action);
      setBulkJobId(jobId);
    } catch (error) {
      const message = getErrorMessage(error);
      setBulkError(message);
      if (!isUnauthenticatedError(error)) {
        pushToast({
          tone: 'error',
          title: `${STORAGE_ACTION_INFO[action].label} selected failed`,
          message,
        });
      }
    } finally {
      setBulkRequestPending(null);
    }
  }

  const hasActiveFilters =
    Boolean(normalizedSearch) ||
    storageFilter !== 'all' ||
    activeCategoryId !== 'all' ||
    sort !== 'createdAt:desc';
  const isInitialLoading = query.isPending;
  const showEmpty = !isInitialLoading && !query.isError && tracks.length === 0;
  const activeCategory = categories.find((category) => category.id === activeCategoryId);

  function clearFilters(): void {
    setSearch('');
    setStorageFilter('all');
    setCategoryFilter('all');
    setSort('createdAt:desc');
  }

  function dismissSpotlight(): void {
    const next = new URLSearchParams(searchParams);
    next.delete('track');
    setSearchParams(next, { replace: true });
  }

  return (
    <>
      <PageHeader
        title="Library"
        description="Search, browse, and move your tracks between local disk and MongoDB GridFS."
      />

      <div className="space-y-5">
        {highlightedTrackId ? (
          <TrackSpotlight trackId={highlightedTrackId} onDismiss={dismissSpotlight} />
        ) : null}

        <section
          aria-label="Library controls"
          className="uw-glass space-y-4 rounded-[1.75rem] p-4 sm:p-5"
        >
          <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
            <div className="relative min-w-0 flex-1">
              <label htmlFor="library-search" className="sr-only">
                Search tracks
              </label>
              <SearchIcon
                className="pointer-events-none absolute top-1/2 left-4 h-4 w-4 -translate-y-1/2 text-muted/70"
              />
              <input
                id="library-search"
                type="search"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                placeholder="Search title, artist, album…"
                className={cx(inputClass, 'min-h-11 py-2.5 pl-11')}
              />
            </div>

            <div
              role="group"
              aria-label="Library view"
              className="flex shrink-0 items-center gap-1 self-end rounded-full border border-white/10 bg-white/[0.035] p-1 sm:self-auto"
            >
              <button
                type="button"
                onClick={() => setView('list')}
                aria-label="List view"
                aria-pressed={view === 'list'}
                title="List view"
                className={cx(
                  'inline-flex h-9 w-9 items-center justify-center rounded-full transition-colors',
                  view === 'list'
                    ? 'bg-white/[0.12] text-ink shadow-[inset_0_1px_0_rgba(255,255,255,0.14)]'
                    : 'text-muted hover:bg-white/[0.06] hover:text-rose-soft',
                )}
              >
                <ListIcon className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={() => setView('grid')}
                aria-label="Grid view"
                aria-pressed={view === 'grid'}
                title="Grid view"
                className={cx(
                  'inline-flex h-9 w-9 items-center justify-center rounded-full transition-colors',
                  view === 'grid'
                    ? 'bg-white/[0.12] text-ink shadow-[inset_0_1px_0_rgba(255,255,255,0.14)]'
                    : 'text-muted hover:bg-white/[0.06] hover:text-rose-soft',
                )}
              >
                <GridIcon className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="flex flex-wrap items-end gap-x-5 gap-y-3">
            <div className="flex flex-wrap items-center gap-2">
              <span id="storage-filter-label" className="text-[0.7rem] font-semibold uppercase tracking-[0.12em] text-muted/75">
                Storage
              </span>
              <div
                role="group"
                aria-labelledby="storage-filter-label"
                className="flex flex-wrap gap-1.5"
              >
                {FILTERS.map((filter) => {
                  const selected = storageFilter === filter.value;
                  return (
                    <button
                      key={filter.value}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => setStorageFilter(filter.value)}
                      className={cx(
                        'inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors',
                        selected
                          ? 'border-ember/45 bg-ember/12 text-ember shadow-[0_0_20px_-10px_rgba(255,181,110,0.8)]'
                          : 'border-white/10 bg-white/[0.035] text-muted hover:border-white/20 hover:text-rose-soft',
                      )}
                    >
                      {filter.value !== 'all' ? (
                        <span
                          aria-hidden="true"
                          className={cx(
                            'h-1.5 w-1.5 rounded-full',
                            STORAGE_STATE_INFO[filter.value].dotClass,
                          )}
                        />
                      ) : null}
                      {filter.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center gap-2">
              <label
                htmlFor="library-sort"
                className="text-[0.7rem] font-semibold uppercase tracking-[0.12em] text-muted/75"
              >
                Sort
              </label>
              <select
                id="library-sort"
                value={sort}
                onChange={(event) => setSort(event.target.value as TrackSort)}
                className={cx(inputClass, 'min-h-9 w-auto rounded-full px-3.5 py-1.5 text-xs')}
              >
                {TRACK_SORTS.map((option) => (
                  <option key={option} value={option}>
                    {TRACK_SORT_INFO[option]}
                  </option>
                ))}
              </select>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 border-t border-white/[0.07] pt-4">
            <span
              id="category-filter-label"
              className="text-[0.7rem] font-semibold uppercase tracking-[0.12em] text-muted/75"
            >
              Category
            </span>
            <div
              role="group"
              aria-labelledby="category-filter-label"
              className="flex flex-wrap gap-1.5"
            >
              <button
                type="button"
                aria-pressed={activeCategoryId === 'all'}
                onClick={() => setCategoryFilter('all')}
                className={cx(
                  'inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors',
                  activeCategoryId === 'all'
                    ? 'border-rose/45 bg-rose/12 text-rose-soft shadow-[0_0_20px_-10px_rgba(255,92,130,0.8)]'
                    : 'border-white/10 bg-white/[0.035] text-muted hover:border-white/20 hover:text-rose-soft',
                )}
              >
                All categories
              </button>
              {categoriesQuery.isPending ? (
                <div
                  role="status"
                  aria-label="Loading categories"
                  className="flex flex-wrap items-center gap-1.5"
                >
                  <span className="sr-only">Loading categories…</span>
                  {[0, 1, 2].map((index) => (
                    <Skeleton key={index} className="h-9 w-24 rounded-full" />
                  ))}
                </div>
              ) : (
                categories.map((category) => {
                  const selected = activeCategoryId === category.id;
                  return (
                    <button
                      key={category.id}
                      type="button"
                      aria-pressed={selected}
                      onClick={() => setCategoryFilter(category.id)}
                      className={cx(
                        'inline-flex min-h-9 items-center gap-1.5 rounded-full border px-3.5 py-1.5 text-xs font-semibold transition-colors',
                        selected
                          ? 'border-rose/45 bg-rose/12 text-rose-soft shadow-[0_0_20px_-10px_rgba(255,92,130,0.8)]'
                          : 'border-white/10 bg-white/[0.035] text-muted hover:border-white/20 hover:text-rose-soft',
                      )}
                    >
                      <span
                        aria-hidden="true"
                        className="h-1.5 w-1.5 rounded-full"
                        style={{ backgroundColor: category.color ?? '#ff5c82' }}
                      />
                      {category.name}
                    </button>
                  );
                })
              )}
            </div>
            <button
              type="button"
              onClick={() => setCategoryManagerOpen(true)}
              aria-label="Manage categories"
              className="ml-auto inline-flex min-h-9 items-center rounded-full border border-white/10 bg-white/[0.04] px-3.5 py-1.5 text-xs font-semibold text-rose-soft transition-colors hover:border-ember/35 hover:bg-white/[0.08] hover:text-ink"
            >
              Manage categories
            </button>
          </div>

          {categoriesQuery.isError && !isUnauthenticatedError(categoriesQuery.error) ? (
            <Alert tone="error" className="text-xs">
              Couldn&apos;t load categories. {getErrorMessage(categoriesQuery.error)}
            </Alert>
          ) : null}
        </section>

        {tracks.length > 0 || bulkJobId ? (
          <section
            aria-label="Bulk storage"
            className="rounded-2xl border border-white/10 bg-white/[0.03] px-4 py-3"
          >
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
              <label className="inline-flex items-center gap-2 text-xs font-semibold text-muted">
                <input
                  type="checkbox"
                  checked={allLoadedSelected}
                  onChange={(event) => toggleAllLoaded(event.target.checked)}
                  disabled={bulkBusy || tracks.length === 0}
                  aria-label="Select all loaded tracks"
                  className="h-4 w-4 cursor-pointer accent-ember disabled:cursor-not-allowed disabled:opacity-50"
                />
                Select all
              </label>
              <span className="text-xs font-semibold text-rose-soft/90">
                {selectedTrackIds.length} selected
              </span>
              {selectedTrackIds.length > 0 ? (
                <div className="flex flex-wrap items-center gap-1.5">
                  {STORAGE_ACTIONS.map((action) => (
                    <Button
                      key={action}
                      type="button"
                      size="sm"
                      variant="secondary"
                      pending={bulkRequestPending === action}
                      disabled={selectedTrackIds.length === 0 || bulkBusy}
                      title={STORAGE_ACTION_INFO[action].title}
                      onClick={() => void handleBulkAction(action)}
                    >
                      {STORAGE_ACTION_INFO[action].label} selected
                    </Button>
                  ))}
                  <Button
                    size="sm"
                    variant="ghost"
                    disabled={bulkBusy}
                    onClick={() => setSelectedIds(new Set())}
                  >
                    Clear selection
                  </Button>
                </div>
              ) : null}
            </div>

            {bulkError ? (
              <Alert tone="error" className="mt-3">
                {bulkError}
              </Alert>
            ) : null}

            {bulkJobId ? (
              <div className="mt-3 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                  <span className="flex items-center gap-1.5 font-semibold text-ink">
                    {bulkJob.isActive ? (
                      <Skeleton className="h-2.5 w-2.5 shrink-0 rounded-full" />
                    ) : null}
                    {bulkJobAction
                      ? `${STORAGE_ACTION_INFO[bulkJobAction].busyLabel} bulk job`
                      : 'Bulk storage job'}
                    {bulkJob.message ? (
                      <span className="font-normal text-muted">· {bulkJob.message}</span>
                    ) : null}
                  </span>
                  <span className="font-semibold tabular-nums text-ember">
                    {bulkJob.progress}%
                  </span>
                </div>
                <div
                  role="progressbar"
                  aria-label="Bulk storage progress"
                  aria-valuemin={0}
                  aria-valuemax={100}
                  aria-valuenow={bulkJob.progress}
                  className="h-2 overflow-hidden rounded-full border border-white/10 bg-white/[0.06]"
                >
                  <div
                    className={cx(
                      'h-full rounded-full transition-[width] duration-300',
                      bulkJob.status === 'failed' ? 'bg-danger' : 'bg-rose',
                    )}
                    style={{ width: `${Math.max(0, Math.min(100, bulkJob.progress))}%` }}
                  />
                </div>

                {bulkResultLoading ? (
                  <div
                    role="status"
                    aria-label="Loading bulk storage report"
                    className="rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-3"
                  >
                    <span className="sr-only">Loading bulk storage report…</span>
                    <div aria-hidden="true" className="space-y-2">
                      <Skeleton className="h-3 w-1/3 rounded-full" />
                      <Skeleton className="h-2.5 w-2/3 rounded-full" />
                    </div>
                  </div>
                ) : null}
                {bulkResultError ? <Alert tone="error">{bulkResultError}</Alert> : null}
                {bulkJob.status === 'failed' ? (
                  <Alert tone="error">
                    Bulk storage failed:{' '}
                    {bulkJob.error?.message ?? bulkJob.streamError ?? 'The job failed.'}
                  </Alert>
                ) : null}

                {bulkResult ? (
                  <div className="rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-3 text-xs">
                    <p className="font-semibold text-ink">
                      {STORAGE_ACTION_INFO[bulkResult.action].successTitle}
                    </p>
                    <p className="mt-1 text-muted">
                      {bulkResult.succeeded} of {bulkResult.total} track
                      {bulkResult.total === 1 ? '' : 's'} processed
                      {bulkResult.failed > 0 ? ` · ${bulkResult.failed} failed` : ''}
                      {bulkResult.skipped > 0 ? ` · ${bulkResult.skipped} skipped` : ''}
                    </p>
                    {bulkResult.failed > 0 ? (
                      <ul
                        aria-label="Bulk storage failures"
                        className="mt-2 space-y-1.5"
                      >
                        {bulkResult.entries
                          .filter((entry) => entry.status === 'failed')
                          .map((entry) => {
                            const track = tracks.find((item) => item.id === entry.trackId);
                            return (
                              <li
                                key={entry.trackId}
                                className="rounded-lg border border-danger/25 bg-danger/5 px-2.5 py-2 text-[0.7rem] text-[#ffc6bf]"
                              >
                                <span className="font-semibold">
                                  {track?.title ?? entry.trackId}
                                </span>
                                {' — '}
                                {entry.error?.message ?? 'Storage operation failed'}
                              </li>
                            );
                          })}
                      </ul>
                    ) : null}
                  </div>
                ) : null}
              </div>
            ) : null}
          </section>
        ) : null}

        {isInitialLoading ? (
          <TrackListSkeleton view={view} label="Loading tracks" />
        ) : query.isError && tracks.length === 0 ? (
          isUnauthenticatedError(query.error) ? null : (
            <div className="space-y-3">
              <Alert tone="error">
                Couldn&apos;t load your library. {getErrorMessage(query.error)}
              </Alert>
              <Button
                variant="secondary"
                onClick={() => void query.refetch()}
                pending={query.isFetching}
              >
                Try again
              </Button>
            </div>
          )
        ) : showEmpty ? (
          hasActiveFilters ? (
            <section className="rounded-[1.75rem] border border-dashed border-white/15 bg-white/[0.025] p-7 text-center sm:p-10">
              <h2 className="font-display text-xl font-semibold tracking-[-0.025em] text-ink">
                No tracks match
              </h2>
              <p className="mx-auto mt-2 max-w-sm text-sm leading-relaxed text-muted">
                Try a different search, category, or storage lane.
              </p>
              <Button variant="secondary" className="mt-5" onClick={clearFilters}>
                Clear search and filters
              </Button>
            </section>
          ) : (
            <LibraryEmpty />
          )
        ) : (
          <>
            <div className="flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-muted">
              <span>
                {tracks.length} track{tracks.length === 1 ? '' : 's'}
                {normalizedSearch ? ` matching “${normalizedSearch}”` : ''}
                {activeCategory ? ` in ${activeCategory.name}` : ''}
              </span>
              {storageFilter !== 'all' ? (
                <span>{STORAGE_STATE_INFO[storageFilter].description}</span>
              ) : null}
            </div>

            <ul
              aria-label="Tracks"
              className={cx(
                view === 'grid'
                  ? 'grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3'
                  : 'space-y-3',
              )}
            >
              {tracks.map((track) => (
                <TrackCard
                  key={track.id}
                  track={track}
                  allTracks={tracks}
                  categories={categories}
                  view={view}
                  highlighted={highlightedTrackId === track.id}
                  selected={selectedIds.has(track.id)}
                  selectionActive={selectedTrackIds.length > 0}
                  selectionDisabled={bulkBusy}
                  onSelectChange={(checked) => toggleTrackSelection(track.id, checked)}
                />
              ))}
            </ul>

            {query.isFetchNextPageError ? (
              <Alert tone="error">
                Couldn&apos;t load more tracks. {getErrorMessage(query.error)}
              </Alert>
            ) : null}

            {query.hasNextPage ? (
              <div className="flex justify-center pt-2">
                <Button
                  variant="secondary"
                  onClick={() => void query.fetchNextPage()}
                  pending={query.isFetchingNextPage}
                  disabled={query.isFetchingNextPage}
                >
                  Load more
                </Button>
              </div>
            ) : (
              <p className="pt-1 text-center text-[0.7rem] text-muted/60">
                End of your library
              </p>
            )}
          </>
        )}
      </div>

      {categoryManagerOpen ? (
        <CategoryManager
          categories={categories}
          onClose={() => setCategoryManagerOpen(false)}
        />
      ) : null}
    </>
  );
}
