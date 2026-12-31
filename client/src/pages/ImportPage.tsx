import { useQueryClient, useQuery } from '@tanstack/react-query';
import { useEffect, useRef, useState, type FormEvent, useCallback } from 'react';
import { useSmoothScroll } from '../hooks/useSmoothScroll';
import { trackKeys, tracksApi, IMPORT_PRESETS, IMPORT_PRESET_INFO } from '../api/tracks';
import type { ImportPreset, SearchResultEntry } from '../api/tracks';
import type { JobEvent, JobEventType } from '../api/jobs';
import {
  CheckIcon,
  CloudIcon,
  DownloadIcon,
  Spinner,
  ChevronUpIcon,
  MusicIcon,
} from '../components/icons';
import { TrackListSkeleton } from '../components/Skeleton';
import { useToasts } from '../components/ToastProvider';
import { Alert, Button, FormField, inputClass, PageHeader } from '../components/ui';
import { useJobStream } from '../hooks/useJobStream';
import { cx } from '../lib/cx';
import { formatDuration } from '../lib/format';
import { getErrorMessage, isUnauthenticatedError } from '../lib/errors';

const PIPELINE_STEPS = [
  { id: 'queued', label: 'Queued' },
  { id: 'downloading', label: 'Downloading' },
  { id: 'transcoding', label: 'Transcoding' },
  { id: 'completed', label: 'Completed' },
] as const;

type DownloadStatus = 'starting' | JobEventType;

interface DownloadItem {
  entry: SearchResultEntry;
  preset: ImportPreset;
  status: DownloadStatus;
  stage: string;
  progress: number;
  message: string | null;
  jobId: string | null;
  trackId: string | null;
  error: string | null;
}

interface JobProgressSnapshot {
  status: JobEventType;
  stage: string;
  progress: number;
  message: string | null;
  trackId: string | null;
  errorMessage: string | null;
  streamError: string | null;
}

function isActiveStatus(status: DownloadStatus): boolean {
  return (
    status === 'starting' ||
    status === 'queued' ||
    status === 'downloading' ||
    status === 'transcoding'
  );
}

function stageIndexFor(status: string): number {
  switch (status) {
    case 'queued':
    case 'starting':
      return 0;
    case 'downloading':
      return 1;
    case 'transcoding':
      return 2;
    case 'completed':
      return 3;
    default:
      return -1;
  }
}

function statusLabelFor(status: string): string {
  switch (status) {
    case 'starting':
      return 'Starting';
    case 'queued':
      return 'Queued';
    case 'downloading':
      return 'Downloading';
    case 'transcoding':
      return 'Transcoding';
    case 'completed':
      return 'Complete';
    case 'failed':
      return 'Failed';
    default:
      return 'Idle';
  }
}

function activeStatusText(item: DownloadItem): string {
  switch (item.status) {
    case 'starting':
      return 'Starting…';
    case 'queued':
      return 'Queued';
    case 'downloading':
      return `Downloading ${item.progress}%`;
    case 'transcoding':
      return `Transcoding ${item.progress}%`;
    default:
      return statusLabelFor(item.status);
  }
}

function JobProgressBridge({
  entryId,
  jobId,
  onProgress,
  onCompleted,
  onFailed,
  onError,
}: {
  entryId: string;
  jobId: string;
  onProgress: (entryId: string, jobId: string, snapshot: JobProgressSnapshot) => void;
  onCompleted: (entryId: string, event: JobEvent) => void;
  onFailed: (entryId: string, event: JobEvent) => void;
  onError: (entryId: string, jobId: string, error: unknown) => void;
}) {
  const job = useJobStream(jobId, {
    onCompleted: (event) => onCompleted(entryId, event),
    onFailed: (event) => onFailed(entryId, event),
    onError: (error) => onError(entryId, jobId, error),
  });

  const errorMessage = job.error?.message ?? null;
  const streamError = job.streamError;
  const status = job.status === 'idle' ? 'queued' : job.status;

  useEffect(() => {
    onProgress(entryId, jobId, {
      status,
      stage: job.stage,
      progress: job.progress,
      message: job.message,
      trackId: job.trackId,
      errorMessage,
      streamError,
    });
  }, [
    entryId,
    jobId,
    status,
    job.stage,
    job.progress,
    job.message,
    job.trackId,
    errorMessage,
    streamError,
    onProgress,
  ]);

  return null;
}

function SearchResultRow({
  entry,
  download,
  expandedId,
  onToggleExpand,
  onDownload,
  scrollTo,
  closeAll,
}: {
  entry: SearchResultEntry;
  download: DownloadItem | undefined;
  expandedId: string | null;
  onToggleExpand: (id: string) => void;
  onDownload: (entry: SearchResultEntry, preset: ImportPreset) => void;
  scrollTo: (element: HTMLElement | null, options?: ScrollIntoViewOptions) => void;
  closeAll: () => void;
}) {
  const activeDownload = download && isActiveStatus(download.status) ? download : null;
  const isDownloaded =
    download?.status === 'completed' || entry.downloadState === 'downloaded';
  const isCloud =
    !isDownloaded && !activeDownload && entry.downloadState === 'previously_downloaded';
  const isExpanded = expandedId === entry.id && !isDownloaded && !activeDownload;
  const optionsRef = useRef<HTMLDivElement>(null);
  const rowRef = useRef<HTMLDivElement>(null);

  // Scroll to options when they expand
  useEffect(() => {
    if (isExpanded && optionsRef.current) {
      requestAnimationFrame(() => {
        scrollTo(optionsRef.current, { block: 'nearest' });
      });
    }
  }, [isExpanded, scrollTo]);

  // Handle click outside to close
  useEffect(() => {
    if (!isExpanded) return;
    function handleClickOutside(event: MouseEvent) {
      // Don't close if clicking anywhere in this result (row or options)
      if (rowRef.current && rowRef.current.contains(event.target as Node)) {
        return;
      }
      closeAll();
    }
    function handleEscape(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        closeAll();
      }
    }
    document.addEventListener('mousedown', handleClickOutside);
    document.addEventListener('keydown', handleEscape);
    return () => {
      document.removeEventListener('mousedown', handleClickOutside);
      document.removeEventListener('keydown', handleEscape);
    };
  }, [isExpanded, closeAll]);

  const rowState = isDownloaded
    ? 'downloaded'
    : activeDownload
      ? activeDownload.status
      : isCloud
        ? 'previously_downloaded'
        : 'not_downloaded';

  return (
    <div ref={rowRef} data-search-result-id={entry.id} data-download-state={rowState}>
      <div
        className={cx(
          'flex items-center gap-3 rounded-xl border p-3 transition-colors',
          'border-white/10 bg-white/[0.03] hover:border-white/20 hover:bg-white/[0.05]',
        )}
      >
        <div className="relative shrink-0 w-14 h-14 rounded-lg overflow-hidden bg-white/5 flex-shrink-0">
          {entry.thumbnail ? (
            <img
              src={entry.thumbnail}
              alt=""
              className="w-full h-full object-cover"
              loading="lazy"
            />
          ) : (
            <div className="w-full h-full flex items-center justify-center text-muted">
              <MusicIcon className="h-6 w-6" />
            </div>
          )}
        </div>

        <div className="min-w-0 flex-1">
          <p className="font-medium text-ink truncate">{entry.title}</p>
          <div className="mt-1 flex items-center gap-2 text-xs text-muted">
            <span className="truncate">{entry.channel}</span>
            <span aria-hidden="true">·</span>
            <span>{formatDuration(entry.duration)}</span>
          </div>
        </div>

        {isDownloaded ? (
          <Button
            variant="ghost"
            size="sm"
            disabled
            data-download-state="downloaded"
            aria-label={`Downloaded: ${entry.title}`}
            title="Already in your library"
            className="shrink-0 text-success disabled:opacity-100"
          >
            <CheckIcon className="h-4 w-4" />
            <span className="text-xs font-semibold">Downloaded</span>
          </Button>
        ) : activeDownload ? (
          <Button
            variant="ghost"
            size="sm"
            disabled
            data-download-state={activeDownload.status}
            aria-label={`${statusLabelFor(activeDownload.status)} ${entry.title}`}
            className="shrink-0 text-ember disabled:opacity-100"
          >
            <Spinner className="h-4 w-4" />
            <span className="text-xs font-semibold tabular-nums">
              {activeStatusText(activeDownload)}
            </span>
          </Button>
        ) : (
          <Button
            variant="ghost"
            size="sm"
            onClick={() => {
              onToggleExpand(entry.id);
            }}
            aria-expanded={isExpanded}
            aria-controls={`search-options-${entry.id}`}
            aria-label={
              isCloud
                ? `Download again: ${entry.title}`
                : `Download options for ${entry.title}`
            }
            title={isCloud ? 'Downloaded before — download again' : 'Download options'}
            data-download-state={isCloud ? 'previously_downloaded' : 'not_downloaded'}
            className="shrink-0"
          >
            {isExpanded ? (
              <ChevronUpIcon className="h-5 w-5" />
            ) : isCloud ? (
              <CloudIcon className="h-5 w-5" />
            ) : (
              <DownloadIcon className="h-5 w-5" />
            )}
            <span className="sr-only">
              {isCloud ? 'Download again' : 'Download'}
            </span>
          </Button>
        )}
      </div>

      {isExpanded && (
        <div
          id={`search-options-${entry.id}`}
          ref={optionsRef}
          className="mt-2 ml-17 scroll-mt-4 scroll-mb-28 rounded-xl border border-white/10 bg-white/[0.02] p-3 animate-slide-down"
          role="region"
          aria-label={`Download options for ${entry.title}`}
        >
          <div className="space-y-2">
            <p className="text-xs font-semibold text-muted uppercase tracking-[0.08em]">
              Choose quality
            </p>
            <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
              {IMPORT_PRESETS.map((presetId) => {
                const info = IMPORT_PRESET_INFO[presetId];
                return (
                  <button
                    key={presetId}
                    type="button"
                    onClick={() => onDownload(entry, presetId)}
                    className={cx(
                      'flex items-center justify-center gap-2 rounded-xl border p-3 text-left transition-colors',
                      'border-white/10 bg-white/[0.03] hover:border-white/20 hover:bg-white/[0.05]',
                    )}
                  >
                    <span className="font-medium text-ink">{info.label}</span>
                    <span className="rounded-full border border-white/10 bg-white/[0.04] px-2 py-0.5 text-[0.62rem] font-semibold uppercase tracking-[0.08em] text-muted">
                      {info.format}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function DownloadProgressCard({ item }: { item: DownloadItem }) {
  const active = isActiveStatus(item.status);
  const failed = item.status === 'failed';
  const completed = item.status === 'completed';
  const stageIndex = stageIndexFor(item.status);
  const presetInfo = IMPORT_PRESET_INFO[item.preset];

  return (
    <div
      data-download-progress={item.entry.id}
      className="rounded-2xl border border-white/10 bg-white/[0.025] p-4"
    >
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold text-ink">{item.entry.title}</p>
          <p className="mt-0.5 text-xs text-muted">{presetInfo.label}</p>
        </div>
        <div className="flex items-center gap-2">
          {active ? (
            <Spinner className="h-4 w-4 text-ember" />
          ) : failed ? (
            <span
              aria-hidden="true"
              className="flex h-5 w-5 items-center justify-center rounded-full bg-danger/20 text-xs font-bold text-danger"
            >
              !
            </span>
          ) : (
            <span
              aria-hidden="true"
              className="flex h-5 w-5 items-center justify-center rounded-full bg-success/20 text-success"
            >
              <CheckIcon className="h-3 w-3" />
            </span>
          )}
          <h2 className="font-display text-base font-semibold tracking-[-0.025em] text-ink">
            {statusLabelFor(item.status)}
          </h2>
        </div>
        <span className="text-sm font-semibold tabular-nums text-ember">
          {item.progress}%
        </span>
      </div>

      <div
        role="progressbar"
        aria-label={`Import progress for ${item.entry.title}`}
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={item.progress}
        className="mt-3 h-2.5 overflow-hidden rounded-full border border-white/10 bg-white/[0.06]"
      >
        <div
          className={cx(
            'h-full rounded-full transition-[width] duration-300',
            failed
              ? 'bg-danger'
              : 'bg-gradient-to-r from-ember via-rose to-crimson shadow-[0_0_18px_rgba(255,92,130,0.55)]',
          )}
          style={{ width: `${Math.max(0, Math.min(100, item.progress))}%` }}
        />
      </div>

      {item.message ? (
        <p className="mt-2.5 text-xs text-muted" aria-live="polite">
          {item.message}
        </p>
      ) : null}

      <ol className="mt-4 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {PIPELINE_STEPS.map((step, index) => {
          const state = completed
            ? 'done'
            : failed
              ? 'idle'
              : index < stageIndex
                ? 'done'
                : index === stageIndex
                  ? 'active'
                  : 'idle';
          return (
            <li
              key={step.id}
              data-step-state={state}
              aria-current={state === 'active' ? 'step' : undefined}
              className={cx(
                'flex items-center gap-2 rounded-xl border px-3 py-2.5 text-xs font-semibold transition-colors',
                state === 'done' && 'border-success/30 bg-success/10 text-success',
                state === 'active' && 'border-ember/45 bg-ember/10 text-ember',
                state === 'idle' && 'border-white/8 bg-white/[0.025] text-muted/65',
              )}
            >
              <span
                aria-hidden="true"
                className={cx(
                  'h-1.5 w-1.5 shrink-0 rounded-full',
                  state === 'done' && 'bg-success',
                  state === 'active' && 'bg-ember shadow-[0_0_10px_rgba(255,181,110,0.9)]',
                  state === 'idle' && 'bg-white/20',
                )}
              />
              {step.label}
            </li>
          );
        })}
      </ol>

      {failed ? (
        <Alert tone="error" className="mt-4">
          Import failed: {item.error ?? 'The import job failed.'}
        </Alert>
      ) : null}

      {completed && item.trackId ? (
        <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-success/30 bg-success/10 px-4 py-3.5">
          <div>
            <p className="text-sm font-semibold text-[#c2f8e4]">Track ready</p>
            <p className="mt-0.5 text-xs text-muted">
              Your audio and cover are stored and ready to browse.
            </p>
          </div>
          <a
            href={`/library?track=${encodeURIComponent(item.trackId)}`}
            className="uw-cta inline-flex min-h-10 items-center justify-center rounded-full border border-white/15 px-4 py-2 text-xs font-semibold text-white transition-[filter,transform] hover:-translate-y-0.5 hover:brightness-110"
          >
            Open new track in library
          </a>
        </div>
      ) : null}
    </div>
  );
}

export default function ImportPage() {
  const queryClient = useQueryClient();
  const { pushToast } = useToasts();
  const scrollTo = useSmoothScroll();
  const searchAnchorRef = useRef<HTMLDivElement>(null);
  const lastScrolledQueryRef = useRef('');
  const activeDownloadsRef = useRef<Set<string>>(new Set());
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [preset] = useState<ImportPreset>('mp3_192');
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [downloads, setDownloads] = useState<Record<string, DownloadItem>>({});
  const [expandedId, setExpandedId] = useState<string | null>(null);

  const closeAll = useCallback(() => setExpandedId(null), []);

  // Debounce search query
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    if (import.meta.env.VITEST) {
      // eslint-disable-next-line react-hooks/set-state-in-effect
      setDebouncedQuery(query);
    } else {
      timer = setTimeout(() => {
        setDebouncedQuery(query);
      }, 300);
    }
    return () => {
      if (timer) clearTimeout(timer);
    };
  }, [query]);

  const { data: searchResults, isLoading: isSearching, isError: searchError } = useQuery({
    queryKey: ['search', debouncedQuery],
    queryFn: ({ signal }) => tracksApi.search(debouncedQuery, signal),
    enabled: debouncedQuery.length >= 2,
    staleTime: 30_000,
  });

  // Scroll so the search bar sits at the top and the first result is in view
  useEffect(() => {
    if (
      searchResults?.entries.length &&
      debouncedQuery &&
      lastScrolledQueryRef.current !== debouncedQuery
    ) {
      lastScrolledQueryRef.current = debouncedQuery;
      requestAnimationFrame(() => {
        scrollTo(searchAnchorRef.current, { block: 'start' });
      });
    }
  }, [searchResults, debouncedQuery, scrollTo]);

  const handleJobProgress = useCallback(
    (entryId: string, jobId: string, snapshot: JobProgressSnapshot) => {
      setDownloads((previous) => {
        const item = previous[entryId];
        if (!item || item.jobId !== jobId) return previous;
        const nextStatus: DownloadStatus = snapshot.streamError
          ? 'failed'
          : snapshot.status;
        const nextError =
          snapshot.errorMessage ??
          snapshot.streamError ??
          (nextStatus === 'failed'
            ? (item.error ?? 'The import job failed.')
            : null);
        const nextTrackId = snapshot.trackId ?? item.trackId;
        if (
          item.status === nextStatus &&
          item.stage === snapshot.stage &&
          item.progress === snapshot.progress &&
          item.message === snapshot.message &&
          item.trackId === nextTrackId &&
          item.error === nextError
        ) {
          return previous;
        }
        return {
          ...previous,
          [entryId]: {
            ...item,
            status: nextStatus,
            stage: snapshot.stage,
            progress: snapshot.progress,
            message: snapshot.message,
            trackId: nextTrackId,
            error: nextError,
          },
        };
      });
    },
    [],
  );

  const handleJobCompleted = useCallback(
    (entryId: string, title: string, event: JobEvent) => {
      activeDownloadsRef.current.delete(entryId);
      setDownloads((previous) => {
        const item = previous[entryId];
        if (!item) return previous;
        return {
          ...previous,
          [entryId]: {
            ...item,
            status: 'completed',
            stage: 'completed',
            progress: 100,
            message: null,
            trackId: event.trackId ?? item.trackId,
            error: null,
          },
        };
      });
      void queryClient.invalidateQueries({ queryKey: trackKeys.all });
      void queryClient.invalidateQueries({ queryKey: ['search'] });
      pushToast({
        tone: 'success',
        title: 'Import complete',
        message: `“${title}” is ready in your library.`,
      });
    },
    [pushToast, queryClient],
  );

  const handleJobFailed = useCallback(
    (entryId: string, _title: string, event: JobEvent) => {
      activeDownloadsRef.current.delete(entryId);
      const message = event.error?.message ?? 'The import job failed.';
      setDownloads((previous) => {
        const item = previous[entryId];
        if (!item) return previous;
        return {
          ...previous,
          [entryId]: {
            ...item,
            status: 'failed',
            stage: 'failed',
            error: message,
          },
        };
      });
      pushToast({ tone: 'error', title: 'Import failed', message });
    },
    [pushToast],
  );

  const handleJobStreamError = useCallback(
    (entryId: string, jobId: string, error: unknown) => {
      if (isUnauthenticatedError(error)) return;
      activeDownloadsRef.current.delete(entryId);
      const message = getErrorMessage(error);
      setDownloads((previous) => {
        const item = previous[entryId];
        if (!item || item.jobId !== jobId) return previous;
        return {
          ...previous,
          [entryId]: {
            ...item,
            status: 'failed',
            stage: 'failed',
            error: message,
          },
        };
      });
      pushToast({
        tone: 'error',
        title: 'Import progress lost',
        message,
      });
    },
    [pushToast],
  );

  async function handleDownload(
    entry: SearchResultEntry,
    selectedPreset: ImportPreset,
  ): Promise<void> {
    if (activeDownloadsRef.current.has(entry.id)) return;
    activeDownloadsRef.current.add(entry.id);
    setSubmitError(null);
    setExpandedId(null);
    setDownloads((previous) => ({
      ...previous,
      [entry.id]: {
        entry,
        preset: selectedPreset,
        status: 'starting',
        stage: 'starting',
        progress: 0,
        message: null,
        jobId: null,
        trackId: null,
        error: null,
      },
    }));

    // Keep the clicked row in view while its download state changes.
    requestAnimationFrame(() => {
      const row = document.querySelector(`[data-search-result-id="${entry.id}"]`);
      scrollTo(row as HTMLElement | null);
    });

    try {
      const result = await tracksApi.importUrl({ url: entry.url, preset: selectedPreset });
      setDownloads((previous) => {
        const item = previous[entry.id];
        if (!item || item.status !== 'starting') return previous;
        return {
          ...previous,
          [entry.id]: {
            ...item,
            jobId: result.jobId,
            status: 'queued',
            stage: 'queued',
          },
        };
      });
    } catch (error) {
      activeDownloadsRef.current.delete(entry.id);
      setDownloads((previous) => {
        if (!previous[entry.id]) return previous;
        const next = { ...previous };
        delete next[entry.id];
        return next;
      });
      if (isUnauthenticatedError(error)) return;
      setSubmitError(getErrorMessage(error));
      void queryClient.invalidateQueries({ queryKey: ['search'] });
    }
  }

  function handleQueryChange(event: React.ChangeEvent<HTMLInputElement>): void {
    const next = event.target.value;
    setQuery(next);
    if (submitError) setSubmitError(null);
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    if (!debouncedQuery.trim()) return;
    setSubmitError(null);
    // If user presses enter without selecting, use first result
    const firstResult = searchResults?.entries[0];
    if (firstResult) {
      void handleDownload(firstResult, preset);
    }
  }

  function handleReset(): void {
    if (Object.values(downloads).some((item) => isActiveStatus(item.status))) return;
    setDownloads({});
    activeDownloadsRef.current.clear();
    setQuery('');
    setDebouncedQuery('');
    setSubmitError(null);
    setExpandedId(null);
    lastScrolledQueryRef.current = '';
  }

  const downloadItems = Object.values(downloads);
  const hasActiveDownloads = downloadItems.some((item) => isActiveStatus(item.status));
  const firstResult = searchResults?.entries[0];
  const firstResultDownload = firstResult ? downloads[firstResult.id] : undefined;
  const firstResultBlocked =
    firstResult !== undefined &&
    ((firstResultDownload !== undefined &&
      (isActiveStatus(firstResultDownload.status) ||
        firstResultDownload.status === 'completed')) ||
      firstResult.downloadState === 'downloaded');

  return (
    <>
      <PageHeader
        title="Import"
        description="Search YouTube, pick a result, choose quality, and import."
      />

      <div className="space-y-5">
        <section className="uw-glass relative overflow-hidden rounded-[2rem] p-5 sm:p-7 lg:p-8">
          <form onSubmit={handleSubmit} noValidate className="space-y-6">
            <div>
              <h2 className="font-display text-xl font-semibold tracking-[-0.03em] text-ink sm:text-2xl">
                Add a track
              </h2>
              <p className="mt-1.5 max-w-lg text-xs leading-relaxed text-muted sm:text-sm">
                Search for an artist or song name. Results show thumbnails, titles, and channels.
              </p>
            </div>

            <FormField
              id="import-search"
              label="Search YouTube"
              hint="Type at least 2 characters to search."
              error={searchError ? String(searchError) : null}
            >
              <div ref={searchAnchorRef} className="relative scroll-mt-4">
                <div className="absolute inset-y-0 left-0 flex items-center pl-4 pointer-events-none text-muted">
                  <MusicIcon className="h-5 w-5" />
                </div>
                <input
                  id="import-search"
                  type="search"
                  inputMode="text"
                  autoComplete="off"
                  placeholder="Artist, song, lyrics…"
                  value={query}
                  onChange={handleQueryChange}
                  className={cx(inputClass, 'pl-12')}
                />
              </div>
            </FormField>

            {debouncedQuery.length >= 2 && isSearching ? (
              <TrackListSkeleton
                count={3}
                label="Loading search results"
                showAction
              />
            ) : debouncedQuery.length >= 2 && searchResults && searchResults.entries.length > 0 ? (
              <div
                className="space-y-3"
                role="region"
                aria-label="Search results"
              >
                {searchResults.entries.map((entry) => (
                  <SearchResultRow
                    key={entry.id}
                    entry={entry}
                    download={downloads[entry.id]}
                    expandedId={expandedId}
                    onToggleExpand={(id) =>
                      setExpandedId((current) => (current === id ? null : id))
                    }
                    onDownload={(target, chosenPreset) => {
                      void handleDownload(target, chosenPreset);
                    }}
                    scrollTo={scrollTo}
                    closeAll={closeAll}
                  />
                ))}
              </div>
            ) : debouncedQuery.length >= 2 && searchResults && searchResults.entries.length === 0 ? (
              <div className="rounded-xl border border-white/10 bg-white/[0.03] p-6 text-center text-muted">
                No results found. Try a different search.
              </div>
            ) : debouncedQuery.length >= 2 && searchError ? (
              <Alert tone="error">Search failed. Please try again.</Alert>
            ) : null}

            {submitError ? <Alert tone="error">{submitError}</Alert> : null}

            <div className="flex flex-wrap items-center gap-3">
              <Button
                type="submit"
                disabled={
                  !debouncedQuery.trim() ||
                  !searchResults?.entries.length ||
                  firstResultBlocked
                }
              >
                Import first result
              </Button>
              {downloadItems.length > 0 ? (
                <Button
                  variant="ghost"
                  onClick={handleReset}
                  disabled={hasActiveDownloads}
                >
                  Clear
                </Button>
              ) : null}
            </div>
          </form>
        </section>

        {downloadItems.length > 0 ? (
          <section
            aria-label="Import progress"
            className="uw-glass relative overflow-hidden rounded-[2rem] p-5 sm:p-7"
          >
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -top-24 -right-16 h-64 w-64 rounded-full bg-[radial-gradient(circle,rgba(255,92,130,0.2),transparent_68%)] blur-2xl"
            />
            <div className="relative">
              <h2 className="font-display text-lg font-semibold tracking-[-0.025em] text-ink">
                Downloads
              </h2>
              <div className="mt-4 space-y-3">
                {downloadItems.map((item) => (
                  <DownloadProgressCard
                    key={`${item.entry.id}:${item.jobId ?? 'starting'}`}
                    item={item}
                  />
                ))}
              </div>
            </div>
          </section>
        ) : null}
      </div>

      {downloadItems
        .filter((item) => item.jobId !== null && isActiveStatus(item.status))
        .map((item) => (
          <JobProgressBridge
            key={`${item.entry.id}:${item.jobId}`}
            entryId={item.entry.id}
            jobId={item.jobId!}
            onProgress={handleJobProgress}
            onCompleted={(entryId, event) =>
              handleJobCompleted(entryId, item.entry.title, event)
            }
            onFailed={(entryId, event) =>
              handleJobFailed(entryId, item.entry.title, event)
            }
            onError={handleJobStreamError}
          />
        ))}
    </>
  );
}
