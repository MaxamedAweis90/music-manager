import { useMutation, useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { Link } from 'react-router-dom';
import { trackKeys, tracksApi, IMPORT_PRESETS, IMPORT_PRESET_INFO } from '../api/tracks';
import type { ImportPreset } from '../api/tracks';
import { CheckIcon, Spinner } from '../components/icons';
import { useToasts } from '../components/ToastProvider';
import { Alert, Button, FormField, inputClass, PageHeader } from '../components/ui';
import { useJobStream } from '../hooks/useJobStream';
import { cx } from '../lib/cx';
import {
  extractYouTubeVideoId,
  validateYouTubeUrl,
  youtubeThumbnailUrl,
} from '../lib/youtube';
import { getErrorMessage, isUnauthenticatedError } from '../lib/errors';

const PIPELINE_STEPS = [
  { id: 'queued', label: 'Queued' },
  { id: 'downloading', label: 'Downloading' },
  { id: 'transcoding', label: 'Transcoding' },
  { id: 'completed', label: 'Completed' },
] as const;

function stageIndexFor(status: string): number {
  switch (status) {
    case 'queued':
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

function ImportVisual() {
  return (
    <svg viewBox="0 0 240 240" className="h-full w-full" aria-hidden="true" focusable="false">
      <defs>
        <linearGradient id="uwImportBeam" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ff5c82" stopOpacity="0.5" />
          <stop offset="1" stopColor="#ff5c82" stopOpacity="0" />
        </linearGradient>
        <radialGradient id="uwImportCore" cx="40%" cy="35%" r="70%">
          <stop offset="0" stopColor="#ff8eab" />
          <stop offset="0.5" stopColor="#d91e45" />
          <stop offset="1" stopColor="#2a0a16" />
        </radialGradient>
      </defs>
      <circle cx="120" cy="120" r="104" fill="none" stroke="#ffe9ee" strokeOpacity="0.08" />
      <circle
        cx="120"
        cy="120"
        r="80"
        fill="none"
        stroke="#ff5c82"
        strokeOpacity="0.22"
        strokeDasharray="3 9"
      />
      <circle cx="120" cy="120" r="58" fill="none" stroke="#ffe9ee" strokeOpacity="0.1" />
      <path d="M120 26v54" stroke="url(#uwImportBeam)" strokeWidth="16" strokeLinecap="round" />
      <g className="uw-pulse-soft">
        <rect
          x="78"
          y="78"
          width="84"
          height="84"
          rx="28"
          fill="url(#uwImportCore)"
          stroke="#ffd3de"
          strokeOpacity="0.3"
        />
      </g>
      <g
        fill="none"
        stroke="#fff3f5"
        strokeWidth="3"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M120 98v42" />
        <path d="m104 126 16 16 16-16" />
        <path d="M94 150v6a8 8 0 0 0 8 8h36a8 8 0 0 0 8-8v-6" />
      </g>
      <circle cx="42" cy="76" r="2" fill="#ffb56e" opacity="0.8" />
      <circle cx="202" cy="158" r="1.6" fill="#ff5c82" opacity="0.7" />
    </svg>
  );
}

export default function ImportPage() {
  const queryClient = useQueryClient();
  const { pushToast } = useToasts();
  const [url, setUrl] = useState('');
  const [preset, setPreset] = useState<ImportPreset>('mp3_192');
  const [urlError, setUrlError] = useState<string | null>(null);
  const [submitError, setSubmitError] = useState<string | null>(null);
  const [jobId, setJobId] = useState<string | null>(null);
  const [coverUrl, setCoverUrl] = useState<string | null>(null);
  const [coverQuality, setCoverQuality] = useState<'maxres' | 'hq'>('maxres');

  const job = useJobStream(jobId, {
    onCompleted() {
      void queryClient.invalidateQueries({ queryKey: trackKeys.all });
      pushToast({
        tone: 'success',
        title: 'Import complete',
        message: 'Your new track is ready in the library.',
      });
    },
    onFailed(event) {
      const message = event.error?.message ?? 'The import job failed.';
      pushToast({ tone: 'error', title: 'Import failed', message });
    },
    onError(error) {
      if (isUnauthenticatedError(error)) return;
      pushToast({
        tone: 'error',
        title: 'Import progress lost',
        message: getErrorMessage(error),
      });
    },
  });

  const importMutation = useMutation({
    mutationFn: (input: { url: string; preset: ImportPreset }) => tracksApi.importUrl(input),
    onSuccess(result) {
      setSubmitError(null);
      setJobId(result.jobId);
    },
    onError(error) {
      setSubmitError(getErrorMessage(error));
    },
  });

  const active = job.isActive;
  const controlsDisabled = active || importMutation.isPending;

  const videoId = extractYouTubeVideoId(url);
  const isValidUrl = videoId !== null && !urlError;

  function handleUrlChange(event: React.ChangeEvent<HTMLInputElement>): void {
    const next = event.target.value;
    setUrl(next);
    if (urlError) setUrlError(null);
    if (submitError) setSubmitError(null);

    const id = extractYouTubeVideoId(next);
    if (id) {
      setCoverUrl(youtubeThumbnailUrl(id, coverQuality));
      setCoverQuality('maxres');
    } else {
      setCoverUrl(null);
    }
  }

  function handleCoverError(): void {
    if (coverQuality === 'maxres') {
      setCoverQuality('hq');
      if (videoId) {
        setCoverUrl(youtubeThumbnailUrl(videoId, 'hq'));
      }
    } else {
      setCoverUrl(null);
    }
  }

  function handleSubmit(event: FormEvent<HTMLFormElement>): void {
    event.preventDefault();
    const validation = validateYouTubeUrl(url);
    if (validation) {
      setUrlError(validation);
      setCoverUrl(null);
      return;
    }
    setUrlError(null);
    setSubmitError(null);
    importMutation.mutate({ url: url.trim(), preset });
  }

  function handleReset(): void {
    setJobId(null);
    setUrl('');
    setUrlError(null);
    setSubmitError(null);
    setCoverUrl(null);
    setCoverQuality('maxres');
    importMutation.reset();
  }

  const failed = job.status === 'failed';
  const completed = job.status === 'completed';
  const stageIndex = stageIndexFor(job.status);
  const failureMessage = job.error?.message ?? job.streamError ?? 'The import job failed.';

  return (
    <>
      <PageHeader
        title="Import"
        description="Paste a YouTube link, choose a quality preset, and follow the pipeline live."
      />

      <div className="space-y-5">
        <section className="uw-glass relative overflow-hidden rounded-[2rem] p-5 sm:p-7 lg:p-8">
          <div
            aria-hidden="true"
            className="pointer-events-none absolute -bottom-28 -left-16 h-72 w-72 rounded-full bg-[radial-gradient(circle,rgba(217,30,69,0.22),transparent_68%)] blur-2xl"
          />
          <form onSubmit={handleSubmit} noValidate className="relative space-y-6">
            <div className="flex items-start justify-between gap-4">
              <div>
                <h2 className="font-display text-xl font-semibold tracking-[-0.03em] text-ink sm:text-2xl">
                  Add a track
                </h2>
                <p className="mt-1.5 max-w-lg text-xs leading-relaxed text-muted sm:text-sm">
                  Single public YouTube videos only. Audio is fetched, transcoded, and stored
                  with a verified WebP cover.
                </p>
              </div>
              <div className="hidden h-24 w-24 shrink-0 sm:block lg:h-28 lg:w-28">
                <ImportVisual />
              </div>
            </div>

            <FormField
              id="import-url"
              label="YouTube URL"
              hint="Allowed hosts: youtube.com, music.youtube.com, and youtu.be."
              error={urlError}
            >
              <input
                id="import-url"
                type="url"
                inputMode="url"
                autoComplete="url"
                placeholder="https://www.youtube.com/watch?v=…"
                value={url}
                onChange={handleUrlChange}
                disabled={controlsDisabled}
                aria-invalid={Boolean(urlError)}
                aria-describedby={`import-url-hint${urlError ? ' import-url-error' : ''}`}
                className={cx(inputClass, urlError && 'border-danger/60')}
              />
            </FormField>

            {isValidUrl && coverUrl ? (
              <div className="relative flex items-center justify-center gap-3">
                <img
                  src={coverUrl}
                  alt="Track cover preview"
                  onError={handleCoverError}
                  loading="lazy"
                  className="rounded-xl border border-white/10 bg-white/[0.03] aspect-video object-cover shadow-[0_0_30px_rgba(255,92,130,0.35)]"
                />
                {coverQuality === 'maxres' && (
                  <span className="absolute bottom-1.5 right-1.5 text-[0.6rem] font-semibold text-muted/70 bg-black/40 px-1.5 py-0.5 rounded-full">
                    preview
                  </span>
                )}
              </div>
            ) : null}

            {isValidUrl ? (
              <fieldset disabled={controlsDisabled} className="space-y-2.5">
                <legend className="text-sm font-semibold text-rose-soft/95">Quality preset</legend>
                <div className="grid gap-2 sm:grid-cols-2">
                  {IMPORT_PRESETS.map((presetId) => {
                    const info = IMPORT_PRESET_INFO[presetId];
                    const selected = preset === presetId;
                    return (
                      <label
                        key={presetId}
                        className={cx(
                          'relative flex cursor-pointer items-start gap-3 rounded-2xl border p-3.5 transition-colors',
                          selected
                            ? 'border-ember/50 bg-ember/[0.08] shadow-[0_0_0_1px_rgba(255,181,110,0.15)_inset]'
                            : 'border-white/10 bg-white/[0.03] hover:border-white/20 hover:bg-white/[0.05]',
                          controlsDisabled && 'cursor-not-allowed opacity-60',
                        )}
                      >
                        <input
                          type="radio"
                          name="preset"
                          value={presetId}
                          checked={selected}
                          onChange={() => setPreset(presetId)}
                          className="sr-only"
                        />
                        <span
                          aria-hidden="true"
                          className={cx(
                            'mt-0.5 flex h-4 w-4 shrink-0 items-center justify-center rounded-full border',
                            selected
                              ? 'border-ember bg-ember text-[#2a0a16]'
                              : 'border-white/25 bg-white/[0.04]',
                          )}
                        >
                          {selected ? <CheckIcon className="h-2.5 w-2.5" /> : null}
                        </span>
                        <span className="min-w-0">
                          <span className="flex flex-wrap items-center gap-2">
                            <span className="text-sm font-semibold text-ink">{info.label}</span>
                            <span className="rounded-full border border-white/10 bg-white/[0.04] px-2 py-0.5 text-[0.62rem] font-semibold uppercase tracking-[0.08em] text-muted">
                              {info.format}
                            </span>
                          </span>
                          <span className="mt-1 block text-xs leading-relaxed text-muted">
                            {info.description}
                          </span>
                        </span>
                      </label>
                    );
                  })}
                </div>
              </fieldset>
            ) : null}

            {submitError ? <Alert tone="error">{submitError}</Alert> : null}

            <div className="flex flex-wrap items-center gap-3">
              <Button
                type="submit"
                pending={importMutation.isPending}
                disabled={controlsDisabled}
              >
                {active ? 'Import in progress…' : 'Import track'}
              </Button>
              {jobId ? (
                <Button
                  variant="ghost"
                  onClick={handleReset}
                  disabled={active || importMutation.isPending}
                >
                  Clear
                </Button>
              ) : null}
            </div>
          </form>
        </section>

        {jobId ? (
          <section
            aria-label="Import progress"
            className="uw-glass relative overflow-hidden rounded-[2rem] p-5 sm:p-7"
          >
            <div
              aria-hidden="true"
              className="pointer-events-none absolute -top-24 -right-16 h-64 w-64 rounded-full bg-[radial-gradient(circle,rgba(255,92,130,0.2),transparent_68%)] blur-2xl"
            />
            <div className="relative">
              <div className="flex flex-wrap items-center justify-between gap-2">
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
                  <h2 className="font-display text-lg font-semibold tracking-[-0.025em] text-ink">
                    {statusLabelFor(job.status)}
                  </h2>
                </div>
                <span className="text-sm font-semibold tabular-nums text-ember">
                  {job.progress}%
                </span>
              </div>

              <div
                role="progressbar"
                aria-label="Import progress"
                aria-valuemin={0}
                aria-valuemax={100}
                aria-valuenow={job.progress}
                className="mt-4 h-2.5 overflow-hidden rounded-full border border-white/10 bg-white/[0.06]"
              >
                <div
                  className={cx(
                    'h-full rounded-full transition-[width] duration-300',
                    failed
                      ? 'bg-danger'
                      : 'bg-gradient-to-r from-ember via-rose to-crimson shadow-[0_0_18px_rgba(255,92,130,0.55)]',
                  )}
                  style={{ width: `${Math.max(0, Math.min(100, job.progress))}%` }}
                />
              </div>

              {job.message ? (
                <p className="mt-2.5 text-xs text-muted" aria-live="polite">
                  {job.message}
                </p>
              ) : null}

              <ol className="mt-5 grid grid-cols-2 gap-2 sm:grid-cols-4">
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
                <Alert tone="error" className="mt-5">
                  Import failed: {failureMessage}
                </Alert>
              ) : null}

              {completed && job.trackId ? (
                <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-success/30 bg-success/10 px-4 py-3.5">
                  <div>
                    <p className="text-sm font-semibold text-[#c2f8e4]">Track ready</p>
                    <p className="mt-0.5 text-xs text-muted">
                      Your audio and cover are stored and ready to browse.
                    </p>
                  </div>
                  <Link
                    to={`/library?track=${encodeURIComponent(job.trackId)}`}
                    className="uw-cta inline-flex min-h-10 items-center justify-center rounded-full border border-white/15 px-4 py-2 text-xs font-semibold text-white transition-[filter,transform] hover:-translate-y-0.5 hover:brightness-110"
                  >
                    Open new track in library
                  </Link>
                </div>
              ) : null}
            </div>
          </section>
        ) : null}
      </div>
    </>
  );
}
