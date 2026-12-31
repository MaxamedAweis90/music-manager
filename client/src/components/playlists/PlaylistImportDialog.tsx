import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useRef, useState, type FormEvent } from 'react';
import { useSmoothScroll } from '../../hooks/useSmoothScroll';
import { jobsApi } from '../../api/jobs';
import {
  playlistKeys,
  playlistsApi,
  type PlaylistImportResult,
  type PlaylistPreviewResult,
} from '../../api/playlists';
import {
  IMPORT_PRESETS,
  IMPORT_PRESET_INFO,
  trackKeys,
  type ImportPreset,
} from '../../api/tracks';
import { useJobStream } from '../../hooks/useJobStream';
import { cx } from '../../lib/cx';
import {
  extractYouTubeVideoId,
  validateYouTubeUrl,
  youtubeThumbnailUrl,
} from '../../lib/youtube';
import { getErrorMessage, isUnauthenticatedError } from '../../lib/errors';
import { Spinner } from '../icons';
import { Skeleton } from '../Skeleton';
import { useToasts } from '../ToastProvider';
import { Alert, Button, FormField, inputClass } from '../ui';

function stageLabel(stage: string): string {
  switch (stage) {
    case 'queued':
      return 'Queued';
    case 'listing':
      return 'Listing playlist entries';
    case 'importing':
      return 'Importing playlist tracks';
    case 'completed':
      return 'Completed';
    case 'failed':
      return 'Failed';
    default:
      return stage || 'Working';
  }
}

export function PlaylistImportDialog({
  onClose,
  onImported,
}: {
  onClose: () => void;
  onImported: (playlistId: string) => void;
}) {
  const queryClient = useQueryClient();
  const { pushToast } = useToasts();
  const [url, setUrl] = useState('');
  const [name, setName] = useState('');
  const [preset, setPreset] = useState<ImportPreset>('mp3_192');
  const [urlError, setUrlError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [jobId, setJobId] = useState<string | null>(null);
  const [result, setResult] = useState<PlaylistImportResult | null>(null);
  const [resultLoading, setResultLoading] = useState(false);
  const [resultError, setResultError] = useState<string | null>(null);
  const [failureMessage, setFailureMessage] = useState<string | null>(null);
  const [preview, setPreview] = useState<PlaylistPreviewResult | null>(null);
  const [previewLoading, setPreviewLoading] = useState(false);
  const [previewError, setPreviewError] = useState<string | null>(null);
  const [selectedIndices, setSelectedIndices] = useState<Set<number>>(
    () => new Set(),
  );
  const importedNotified = useRef(false);
  const scrollTo = useSmoothScroll();
  const entryRefs = useRef<Map<number, HTMLLIElement>>(new Map());

  const job = useJobStream(jobId, {
    onCompleted(event) {
      importedNotified.current = true;
      setResultLoading(true);
      setResultError(null);
      void jobsApi
        .get(event.jobId)
        .then(({ job: finished }) => {
          const parsed = (finished.result ?? null) as PlaylistImportResult | null;
          if (!parsed) {
            setResultError('The playlist import finished without a result report.');
            return;
          }
          setResult(parsed);
          void queryClient.invalidateQueries({ queryKey: playlistKeys.lists() });
          void queryClient.invalidateQueries({ queryKey: trackKeys.all });
          if (parsed.playlistId) onImported(parsed.playlistId);
          pushToast({
            tone: parsed.failed > 0 ? 'info' : 'success',
            title: 'Playlist import complete',
            message: `${parsed.imported} imported, ${parsed.failed} failed, ${parsed.skipped} skipped.`,
          });
        })
        .catch((error: unknown) => {
          if (isUnauthenticatedError(error)) return;
          setResultError(getErrorMessage(error));
        })
        .finally(() => setResultLoading(false));
    },
    onFailed(event) {
      const message = event.error?.message ?? 'The playlist import job failed.';
      setFailureMessage(message);
      pushToast({ tone: 'error', title: 'Playlist import failed', message });
    },
    onError(error) {
      if (isUnauthenticatedError(error)) return;
      const message = getErrorMessage(error);
      setFailureMessage(message);
      pushToast({ tone: 'error', title: 'Playlist import progress lost', message });
    },
  });

  const importMutation = useMutation({
    mutationFn: (input: {
      url: string;
      preset: ImportPreset;
      name?: string;
      entryIndices: number[];
    }) => playlistsApi.importUrl(input),
    onSuccess(response) {
      setSubmitError(null);
      setFailureMessage(null);
      setResult(null);
      setResultError(null);
      importedNotified.current = false;
      setJobId(response.jobId);
    },
    onError(error) {
      setSubmitError(getErrorMessage(error));
    },
  });

  const active = job.isActive;
  const busy =
    active || importMutation.isPending || resultLoading || previewLoading;
  const locked = busy || jobId !== null;
  const completed = job.status === 'completed';
  const failed = job.status === 'failed';
  const selectedCount = selectedIndices.size;
  const hasSelection = selectedCount > 0;

  function handleUrlChange(event: React.ChangeEvent<HTMLInputElement>): void {
    const next = event.target.value;
    setUrl(next);
    if (urlError) setUrlError(null);
    if (submitError) setSubmitError(null);
    setPreview(null);
    setPreviewError(null);
    setSelectedIndices(new Set());
  }

  async function handlePreview(): Promise<void> {
    const validation = validateYouTubeUrl(url);
    if (validation) {
      setUrlError(validation);
      return;
    }
    setUrlError(null);
    setSubmitError(null);
    setPreview(null);
    setPreviewError(null);
    setPreviewLoading(true);
    try {
      const data = await playlistsApi.previewPlaylistEntries(url.trim());
      setPreview(data);
      // Select all entries by default.
      setSelectedIndices(
        new Set(data.entries.map((entry) => entry.index)),
      );
    } catch (error) {
      if (isUnauthenticatedError(error)) return;
      setPreviewError(getErrorMessage(error));
    } finally {
      setPreviewLoading(false);
    }
  }

  function toggleEntry(index: number): void {
    setSelectedIndices((previous) => {
      const next = new Set(previous);
      if (next.has(index)) next.delete(index);
      else next.add(index);
      return next;
    });
    // Scroll to the toggled entry
    requestAnimationFrame(() => {
      const el = entryRefs.current.get(index);
      if (el) scrollTo(el);
    });
  }

  function toggleAll(checked: boolean): void {
    if (checked) {
      setSelectedIndices(
        new Set((preview?.entries.map((entry) => entry.index) ?? [])),
      );
    } else {
      setSelectedIndices(new Set());
    }
    // Scroll to first entry when selecting all
    if (checked) {
      requestAnimationFrame(() => {
        const firstEl = entryRefs.current.get(0);
        if (firstEl) scrollTo(firstEl);
      });
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    doSubmit();
  }

  function doSubmit(): void {
    const validation = validateYouTubeUrl(url);
    if (validation) {
      setUrlError(validation);
      return;
    }
    if (!hasSelection) {
      setSubmitError('Select at least one entry to import.');
      return;
    }
    setUrlError(null);
    setSubmitError(null);
    const trimmedName = name.trim();
    const indices = Array.from(selectedIndices).sort((a, b) => a - b);
    importMutation.mutate({
      url: url.trim(),
      preset,
      ...(trimmedName ? { name: trimmedName } : {}),
      entryIndices: indices,
    });
  }

  function handleReset(): void {
    setJobId(null);
    setResult(null);
    setResultError(null);
    setFailureMessage(null);
    setSubmitError(null);
    setUrlError(null);
    setPreview(null);
    setPreviewError(null);
    setSelectedIndices(new Set());
    importMutation.reset();
  }

  function handleClose(): void {
    if (!busy) onClose();
  }

  return (
    <div className="fixed inset-0 z-[60] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm">
      <div
        role="dialog"
        aria-modal="true"
        aria-label="Import playlist"
        className="uw-glass relative max-h-[90vh] w-full max-w-xl overflow-y-auto rounded-[1.75rem] bg-[linear-gradient(145deg,rgba(42,10,22,0.97),rgba(12,3,7,0.98))] p-6 shadow-[0_40px_120px_-30px_rgba(0,0,0,0.98)]"
      >
        <h2 className="font-display text-xl font-semibold tracking-[-0.025em] text-ink">
          Import playlist
        </h2>
        <p className="mt-1.5 text-sm leading-relaxed text-muted">
          Paste a public YouTube playlist link, preview the entries, then choose
          which ones to import. Entries are imported one at a time through the
          same queue, and failed entries are reported without stopping the rest.
        </p>

        <form onSubmit={handleSubmit} noValidate className="mt-5 space-y-4">
          <FormField
            id="playlist-import-url"
            label="Playlist URL"
            hint="Example: https://www.youtube.com/playlist?list=…"
            error={urlError}
          >
            <input
              id="playlist-import-url"
              type="url"
              inputMode="url"
              autoComplete="url"
              placeholder="https://www.youtube.com/playlist?list=…"
              value={url}
              onChange={handleUrlChange}
              disabled={locked}
              aria-invalid={Boolean(urlError)}
              className={cx(inputClass, urlError && 'border-danger/60')}
            />
          </FormField>

          <div className="flex items-center gap-2">
            <Button
              type="button"
              variant="secondary"
              onClick={handlePreview}
              disabled={!url.trim() || previewLoading || locked}
              pending={previewLoading}
            >
              {previewLoading ? 'Loading entries…' : 'Preview entries'}
            </Button>
            {previewError && (
              <Alert tone="error">{previewError}</Alert>
            )}
          </div>

          {!jobId ? (
            <div className="grid gap-4 sm:grid-cols-2">
              <FormField id="playlist-import-name" label="Playlist name (optional)">
                <input
                  id="playlist-import-name"
                  value={name}
                  onChange={(event) => setName(event.target.value)}
                  placeholder="Defaults to the playlist title"
                  maxLength={160}
                  disabled={locked}
                  className={inputClass}
                />
              </FormField>
              <FormField id="playlist-import-preset" label="Quality preset">
                <select
                  id="playlist-import-preset"
                  value={preset}
                  onChange={(event) => setPreset(event.target.value as ImportPreset)}
                  disabled={locked}
                  className={cx(inputClass, 'min-h-12')}
                >
                  {IMPORT_PRESETS.map((presetId) => (
                    <option key={presetId} value={presetId}>
                      {IMPORT_PRESET_INFO[presetId].label}
                    </option>
                  ))}
                </select>
              </FormField>
            </div>
          ) : null}

          {previewLoading ? (
            <section
              role="status"
              aria-label="Loading playlist entries"
              className="space-y-3 rounded-2xl border border-white/10 bg-white/[0.03] p-4"
            >
              <span className="sr-only">Loading playlist entries…</span>
              <div aria-hidden="true" className="space-y-1.5">
                {[0, 1, 2, 3].map((index) => (
                  <div
                    key={index}
                    className="flex items-center gap-2.5 rounded-xl border border-white/8 bg-white/[0.025] p-3"
                  >
                    <Skeleton className="h-4 w-4 shrink-0 rounded" />
                    <Skeleton className="h-12 w-12 shrink-0 rounded-xl" />
                    <div className="min-w-0 flex-1 space-y-2">
                      <Skeleton className="h-3.5 w-3/5 rounded-full" />
                      <Skeleton className="h-2.5 w-2/5 rounded-full" />
                    </div>
                  </div>
                ))}
              </div>
            </section>
          ) : null}

          {preview && !jobId ? (
            <section
              aria-label="Playlist entries"
              className="space-y-3 rounded-2xl border border-white/10 bg-white/[0.03] p-4"
            >
              <div className="flex items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-semibold text-ink">
                    {preview.title}
                  </p>
                  <p className="mt-0.5 text-xs text-muted">
                    {preview.entries.length} entr{preview.entries.length === 1 ? 'y' : 'ies'}
                  </p>
                </div>
                <Button
                  size="sm"
                  variant="ghost"
                  onClick={() => toggleAll(selectedCount === preview.entries.length)}
                >
                  {selectedCount === preview.entries.length ? 'Select none' : 'Select all'}
                </Button>
              </div>

              <ul
                aria-label="Playlist entries"
                className="max-h-72 space-y-1.5 overflow-y-auto pr-1"
              >
                {preview.entries.map((entry) => {
                  const videoId = entry.sourceId ?? extractYouTubeVideoId(entry.url ?? '');
                  const thumb = videoId ? youtubeThumbnailUrl(videoId, 'hq') : null;
                  const isSelected = selectedIndices.has(entry.index);
                  return (
                    <li
                      ref={(el) => {
                        if (el) entryRefs.current.set(entry.index, el);
                        else entryRefs.current.delete(entry.index);
                      }}
                      key={entry.index}
                      className={cx(
                        'flex items-start gap-2.5 rounded-xl border p-3 transition-colors',
                        isSelected
                          ? 'border-ember/50 bg-ember/[0.08]'
                          : 'border-white/8 bg-white/[0.025] hover:border-white/20',
                      )}
                    >
                      <input
                        type="checkbox"
                        checked={isSelected}
                        onChange={() => toggleEntry(entry.index)}
                        className="mt-1 h-4 w-4 shrink-0 cursor-pointer accent-ember disabled:cursor-not-allowed disabled:opacity-50"
                        disabled={locked}
                      />
                      {thumb ? (
                        <img
                          src={thumb}
                          alt=""
                          className="w-12 h-12 shrink-0 rounded-xl object-cover border border-white/10 bg-black/20"
                          onError={(event) => {
                            (event.target as HTMLImageElement).src = '';
                          }}
                        />
                      ) : (
                        <div className="w-12 h-12 shrink-0 rounded-xl bg-white/[0.05] flex items-center justify-center text-[0.6rem] text-muted">
                          ?
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <p className="truncate font-semibold text-ink">
                          {entry.index + 1}. {entry.title}
                        </p>
                        {entry.url ? (
                          <p className="mt-0.5 text-[0.65rem] text-muted/70 truncate">
                            {entry.url}
                          </p>
                        ) : null}
                      </div>
                    </li>
                  );
                })}
              </ul>

              <div className="flex items-center justify-between gap-3 pt-2 border-t border-white/10">
                <span className="text-xs font-semibold text-muted">
                  {selectedCount} of {preview.entries.length} selected
                </span>
              </div>
            </section>
          ) : null}

          {submitError ? <Alert tone="error">{submitError}</Alert> : null}

          {jobId ? (
            <section
              aria-label="Playlist import progress"
              className="space-y-3 rounded-2xl border border-white/10 bg-white/[0.035] p-4"
            >
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="flex items-center gap-2 text-sm font-semibold text-ink">
                  {busy ? (
                    <Spinner className="h-4 w-4 text-ember" />
                  ) : failed ? (
                    <span aria-hidden="true" className="text-danger">
                      !
                    </span>
                  ) : (
                    <span aria-hidden="true" className="text-success">
                      ✓
                    </span>
                  )}
                  {stageLabel(job.stage || job.status)}
                </span>
                <span className="text-sm font-semibold tabular-nums text-ember">
                  {job.progress}%
                </span>
              </div>
              <div
                role="progressbar"
                aria-label="Playlist import progress"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={job.progress}
                className="h-2.5 overflow-hidden rounded-full border border-white/10 bg-white/[0.06]"
              >
                <div
                  className={cx(
                    'h-full rounded-full transition-[width] duration-300',
                    failed
                      ? 'bg-danger'
                      : 'bg-gradient-to-r from-ember via-rose to-crimson',
                  )}
                  style={{ width: `${Math.max(0, Math.min(100, job.progress))}%` }}
                />
              </div>
              {job.message ? (
                <p className="text-xs text-muted" aria-live="polite">
                  {job.message}
                </p>
              ) : null}
              {failureMessage ? (
                <Alert tone="error">Playlist import failed: {failureMessage}</Alert>
              ) : null}
              {resultLoading ? (
                <div
                  role="status"
                  aria-label="Loading playlist import report"
                  className="rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-3"
                >
                  <span className="sr-only">Loading playlist import report…</span>
                  <div aria-hidden="true" className="space-y-2">
                    <Skeleton className="h-3.5 w-2/5 rounded-full" />
                    <Skeleton className="h-2.5 w-3/5 rounded-full" />
                  </div>
                </div>
              ) : null}
              {resultError ? <Alert tone="error">{resultError}</Alert> : null}
              {completed && result ? (
                <div className="space-y-3">
                  <div className="rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-3">
                    <p className="text-sm font-semibold text-ink">
                      {result.playlistTitle}
                    </p>
                    <p className="mt-0.5 text-xs text-muted">
                      {result.imported} imported · {result.failed} failed · {result.skipped}{' '}
                      skipped · {result.total} total
                    </p>
                  </div>
                  <ul
                    aria-label="Playlist import entries"
                    className="max-h-56 space-y-1.5 overflow-y-auto pr-1"
                  >
                    {result.entries.map((entry) => (
                      <li
                        key={`${entry.index}-${entry.sourceId ?? entry.title}`}
                        data-entry-status={entry.status}
                        className="flex items-start gap-2.5 rounded-xl border border-white/8 bg-white/[0.025] px-3 py-2 text-xs"
                      >
                        <span
                          aria-hidden="true"
                          className={cx(
                            'mt-1 h-2 w-2 shrink-0 rounded-full',
                            entry.status === 'imported'
                              ? 'bg-success'
                              : entry.status === 'failed'
                                ? 'bg-danger'
                                : 'bg-muted/50',
                          )}
                        />
                        <div className="min-w-0 flex-1">
                          <p className="truncate font-semibold text-ink">
                            {entry.index + 1}. {entry.title}
                          </p>
                          <p className="mt-0.5 text-[0.68rem] capitalize text-muted">
                            {entry.status}
                            {entry.error ? ` — ${entry.error}` : ''}
                          </p>
                        </div>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </section>
          ) : null}

          <div className="flex flex-wrap justify-end gap-2 pt-1">
            {jobId && completed ? (
              <>
                <Button variant="ghost" onClick={handleReset} disabled={busy}>
                  Import another
                </Button>
                <Button onClick={handleClose} disabled={busy}>
                  Done
                </Button>
              </>
            ) : jobId && failed ? (
              <>
                <Button variant="ghost" onClick={handleClose} disabled={busy}>
                  Close
                </Button>
                <Button variant="secondary" onClick={handleReset} disabled={busy}>
                  Try again
                </Button>
              </>
            ) : preview ? (
              <>
                <Button variant="ghost" onClick={handleClose} disabled={busy}>
                  Cancel
                </Button>
                <Button
                  type="submit"
                  pending={busy}
                  disabled={locked || !hasSelection}
                >
                  Import selected ({selectedCount})
                </Button>
              </>
            ) : (
              <>
                <Button variant="ghost" onClick={handleClose} disabled={busy}>
                  Cancel
                </Button>
                <Button
                  type="submit"
                  pending={busy}
                  disabled={locked}
                >
                  Start import
                </Button>
              </>
            )}
          </div>
        </form>
      </div>
    </div>
  );
}
