import { useQueryClient } from '@tanstack/react-query';
import { useState } from 'react';
import { jobsApi } from '../../api/jobs';
import { settingsKeys } from '../../api/settings';
import {
  storageApi,
  type ReconcileActions,
  type ReconcileJobResult,
  type ReconcileReport,
} from '../../api/storage';
import { trackKeys } from '../../api/tracks';
import { useJobStream } from '../../hooks/useJobStream';
import { getErrorMessage, isUnauthenticatedError } from '../../lib/errors';
import { formatDateTime, formatFileSize } from '../../lib/format';
import { ConfirmDialog } from '../ConfirmDialog';
import { Skeleton } from '../Skeleton';
import { Alert, Button } from '../ui';

function SummaryCard({ label, value }: { label: string; value: number }) {
  return (
    <div className="rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-3">
      <dt className="text-[0.68rem] font-semibold uppercase tracking-[0.1em] text-muted/75">
        {label}
      </dt>
      <dd className="mt-1 font-display text-xl font-semibold tabular-nums text-ink">
        {value}
      </dd>
    </div>
  );
}

export function ReconciliationPanel() {
  const queryClient = useQueryClient();
  const [jobId, setJobId] = useState<string | null>(null);
  const [mode, setMode] = useState<'scan' | 'apply'>('scan');
  const [requestPending, setRequestPending] = useState<'scan' | 'apply' | null>(null);
  const [requestError, setRequestError] = useState<string | null>(null);
  const [report, setReport] = useState<ReconcileReport | null>(null);
  const [actions, setActions] = useState<ReconcileActions | null>(null);
  const [resultLoading, setResultLoading] = useState(false);
  const [resultError, setResultError] = useState<string | null>(null);
  const [applyDialogOpen, setApplyDialogOpen] = useState(false);
  const [applyDialogError, setApplyDialogError] = useState<string | null>(null);

  const job = useJobStream(jobId, {
    onCompleted(event) {
      setResultLoading(true);
      setResultError(null);
      void jobsApi
        .get(event.jobId)
        .then(({ job: finished }) => {
          const parsed = (finished.result ?? null) as ReconcileJobResult | null;
          if (!parsed) {
            setResultError('The reconciliation job finished without a report.');
            return;
          }
          setReport(parsed.report);
          setActions(parsed.apply ? parsed.actions : null);
          setMode(parsed.apply ? 'apply' : 'scan');
          if (parsed.apply) {
            void queryClient.invalidateQueries({ queryKey: settingsKeys.status });
            void queryClient.invalidateQueries({ queryKey: trackKeys.all });
          }
        })
        .catch((error: unknown) => {
          if (isUnauthenticatedError(error)) return;
          setResultError(getErrorMessage(error));
        })
        .finally(() => setResultLoading(false));
    },
    onFailed(event) {
      setRequestError(event.error?.message ?? 'The reconciliation job failed.');
    },
    onError(error) {
      if (isUnauthenticatedError(error)) return;
      setRequestError(getErrorMessage(error));
    },
  });

  const busy =
    job.isActive || requestPending !== null || resultLoading;

  async function handleScan(): Promise<void> {
    setRequestError(null);
    setResultError(null);
    setActions(null);
    setRequestPending('scan');
    try {
      const response = await storageApi.reconcile(false);
      setMode('scan');
      setJobId(response.jobId);
    } catch (error) {
      setRequestError(getErrorMessage(error));
    } finally {
      setRequestPending(null);
    }
  }

  async function handleApplyConfirm(): Promise<void> {
    setApplyDialogError(null);
    setRequestError(null);
    setResultError(null);
    setRequestPending('apply');
    try {
      const response = await storageApi.reconcile(true);
      setMode('apply');
      setApplyDialogOpen(false);
      setJobId(response.jobId);
    } catch (error) {
      setApplyDialogError(getErrorMessage(error));
    } finally {
      setRequestPending(null);
    }
  }

  const orphanLocal = report?.summary.orphanLocal ?? 0;
  const orphanGridfs = report?.summary.orphanGridfs ?? 0;
  const missingLocal = report?.summary.missingLocal ?? 0;
  const missingGridfs = report?.summary.missingGridfs ?? 0;
  const hasReport = report !== null;
  const hasIssues =
    orphanLocal + orphanGridfs + missingLocal + missingGridfs > 0;
  const canApply = orphanLocal + orphanGridfs > 0;

  return (
    <div className="uw-glass rounded-panel p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="max-w-2xl">
          <p className="text-sm leading-relaxed text-muted">
            Scan <code className="text-rose-soft/90">storage/tracks</code>,{' '}
            <code className="text-rose-soft/90">storage/covers</code>, and GridFS against
            your track records. Reports orphan files and missing copies first; cleanup only
            runs after you confirm it.
          </p>
        </div>
        <Button
          variant="secondary"
          onClick={() => void handleScan()}
          pending={requestPending === 'scan'}
          disabled={busy}
        >
          Run reconciliation scan
        </Button>
      </div>

      {requestError ? (
        <Alert tone="error" className="mt-4">
          {requestError}
        </Alert>
      ) : null}

      {jobId ? (
        <div className="mt-4 space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
            <span className="flex items-center gap-1.5 font-semibold text-ink">
              {job.isActive ? (
                <Skeleton className="h-2.5 w-2.5 shrink-0 rounded-full" />
              ) : null}
              {mode === 'apply' ? 'Applying cleanup' : 'Scanning storage'}
              {job.message ? (
                <span className="font-normal text-muted">· {job.message}</span>
              ) : null}
            </span>
            <span className="font-semibold tabular-nums text-ember">
              {job.progress}%
            </span>
          </div>
          <div
            role="progressbar"
            aria-label="Reconciliation progress"
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={job.progress}
            className="h-2.5 overflow-hidden rounded-full border border-white/10 bg-white/[0.06]"
          >
            <div
              className={
                job.status === 'failed'
                  ? 'h-full rounded-full bg-danger transition-[width] duration-300'
                  : 'h-full rounded-full bg-gradient-to-r from-ember via-rose to-crimson transition-[width] duration-300'
              }
              style={{ width: `${Math.max(0, Math.min(100, job.progress))}%` }}
            />
          </div>
          {job.status === 'failed' ? (
            <Alert tone="error">
              Reconciliation failed:{' '}
              {job.error?.message ?? job.streamError ?? 'The job failed.'}
            </Alert>
          ) : null}
          {resultLoading ? (
            <div
              role="status"
              aria-label="Loading reconciliation report"
              className="rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-3"
            >
              <span className="sr-only">Loading reconciliation report…</span>
              <div aria-hidden="true" className="space-y-2">
                <Skeleton className="h-3 w-1/3 rounded-full" />
                <Skeleton className="h-2.5 w-2/3 rounded-full" />
              </div>
            </div>
          ) : null}
          {resultError ? <Alert tone="error">{resultError}</Alert> : null}
        </div>
      ) : null}

      {hasReport ? (
        <section
          aria-label="Reconciliation report"
          className="mt-4 space-y-4 rounded-2xl border border-white/10 bg-white/[0.025] p-4"
        >
          <div className="flex flex-wrap items-start justify-between gap-2">
            <div>
              <h3 className="font-display text-lg font-semibold tracking-[-0.025em] text-ink">
                {actions ? 'Report before cleanup' : 'Reconciliation report'}
              </h3>
              <p className="mt-0.5 text-xs text-muted">
                Scanned {report.trackCount} track{report.trackCount === 1 ? '' : 's'} ·{' '}
                {formatDateTime(report.scannedAt)}
              </p>
            </div>
            <span className="rounded-full border border-white/10 bg-white/[0.04] px-2.5 py-1 text-[0.68rem] font-semibold text-muted">
              {report.scanned.localAudioFiles} local audio · {report.scanned.localCoverFiles}{' '}
              local cover · {report.scanned.gridfsAudioFiles} GridFS audio ·{' '}
              {report.scanned.gridfsCoverFiles} GridFS cover
            </span>
          </div>

          <dl className="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <SummaryCard label="Orphan local" value={orphanLocal} />
            <SummaryCard label="Orphan GridFS" value={orphanGridfs} />
            <SummaryCard label="Missing local" value={missingLocal} />
            <SummaryCard label="Missing GridFS" value={missingGridfs} />
          </dl>

          {!hasIssues ? (
            <Alert tone="success">
              No orphan files or missing copies were found.
            </Alert>
          ) : (
            <div className="space-y-3 text-xs">
              {report.orphans.local.length > 0 ? (
                <div>
                  <h4 className="font-semibold text-rose-soft/95">
                    Orphan local files
                  </h4>
                  <ul
                    aria-label="Orphan local files"
                    className="mt-1.5 space-y-1.5 text-muted"
                  >
                    {report.orphans.local.map((file) => (
                      <li
                        key={`${file.kind}-${file.file}`}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/8 bg-white/[0.025] px-2.5 py-1.5"
                      >
                        <span>
                          <span className="font-semibold uppercase text-rose-soft/85">
                            {file.kind}
                          </span>{' '}
                          {file.file}
                        </span>
                        <span className="tabular-nums text-muted/75">
                          {formatFileSize(file.sizeBytes)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              {report.orphans.gridfs.length > 0 ? (
                <div>
                  <h4 className="font-semibold text-rose-soft/95">
                    Orphan GridFS files
                  </h4>
                  <ul
                    aria-label="Orphan GridFS files"
                    className="mt-1.5 space-y-1.5 text-muted"
                  >
                    {report.orphans.gridfs.map((file) => (
                      <li
                        key={`${file.kind}-${file.id}`}
                        className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-white/8 bg-white/[0.025] px-2.5 py-1.5"
                      >
                        <span>
                          <span className="font-semibold uppercase text-rose-soft/85">
                            {file.kind}
                          </span>{' '}
                          {file.filename || file.id}
                        </span>
                        <span className="tabular-nums text-muted/75">
                          {formatFileSize(file.sizeBytes)}
                        </span>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              {report.missing.local.length > 0 ? (
                <div>
                  <h4 className="font-semibold text-rose-soft/95">
                    Missing local copies
                  </h4>
                  <ul
                    aria-label="Missing local copies"
                    className="mt-1.5 space-y-1.5 text-muted"
                  >
                    {report.missing.local.map((entry) => (
                      <li
                        key={`${entry.trackId}-${entry.kind}-${entry.file}`}
                        className="rounded-lg border border-white/8 bg-white/[0.025] px-2.5 py-1.5"
                      >
                        <span className="font-semibold uppercase text-rose-soft/85">
                          {entry.kind}
                        </span>{' '}
                        {entry.file} · track {entry.trackId}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              {report.missing.gridfs.length > 0 ? (
                <div>
                  <h4 className="font-semibold text-rose-soft/95">
                    Missing GridFS copies
                  </h4>
                  <ul
                    aria-label="Missing GridFS copies"
                    className="mt-1.5 space-y-1.5 text-muted"
                  >
                    {report.missing.gridfs.map((entry) => (
                      <li
                        key={`${entry.trackId}-${entry.kind}-${entry.id}`}
                        className="rounded-lg border border-white/8 bg-white/[0.025] px-2.5 py-1.5"
                      >
                        <span className="font-semibold uppercase text-rose-soft/85">
                          {entry.kind}
                        </span>{' '}
                        {entry.id} · track {entry.trackId}
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}
            </div>
          )}

          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-white/10 pt-3">
            <p className="max-w-xl text-xs leading-relaxed text-muted">
              Cleanup quarantines orphan local files to{' '}
              <code className="text-rose-soft/90">storage/quarantine/</code> and permanently
              deletes orphan GridFS files. Missing copies are never removed.
            </p>
            <Button
              variant="danger"
              onClick={() => {
                setApplyDialogError(null);
                setApplyDialogOpen(true);
              }}
              disabled={!canApply || busy}
            >
              Apply cleanup
            </Button>
          </div>
        </section>
      ) : null}

      {actions ? (
        <section
          aria-label="Reconciliation cleanup result"
          className="mt-4 space-y-2 rounded-2xl border border-success/25 bg-success/[0.06] p-4 text-xs"
        >
          <h3 className="font-display text-base font-semibold tracking-[-0.02em] text-ink">
            Cleanup applied
          </h3>
          <p className="text-muted">
            {actions.quarantinedLocal.length} local file
            {actions.quarantinedLocal.length === 1 ? '' : 's'} quarantined ·{' '}
            {actions.deletedGridfs.length} GridFS file
            {actions.deletedGridfs.length === 1 ? '' : 's'} deleted
            {actions.errors.length > 0
              ? ` · ${actions.errors.length} error${actions.errors.length === 1 ? '' : 's'}`
              : ''}
          </p>
          {actions.quarantinedLocal.length > 0 ? (
            <ul aria-label="Quarantined files" className="space-y-1 text-muted">
              {actions.quarantinedLocal.map((entry) => (
                <li key={`${entry.kind}-${entry.file}`}>
                  {entry.file} → {entry.quarantineFile}
                </li>
              ))}
            </ul>
          ) : null}
          {actions.deletedGridfs.length > 0 ? (
            <ul aria-label="Deleted GridFS files" className="space-y-1 text-muted">
              {actions.deletedGridfs.map((entry) => (
                <li key={`${entry.kind}-${entry.id}`}>
                  {entry.kind} {entry.id}
                </li>
              ))}
            </ul>
          ) : null}
          {actions.errors.length > 0 ? (
            <Alert tone="error">
              <ul className="space-y-1">
                {actions.errors.map((entry, index) => (
                  <li key={`${entry.kind}-${entry.target}-${index}`}>
                    {entry.kind} {entry.target}: {entry.message}
                  </li>
                ))}
              </ul>
            </Alert>
          ) : null}
        </section>
      ) : null}

      <ConfirmDialog
        open={applyDialogOpen}
        title="Apply reconciliation cleanup?"
        description={
          <>
            This moves {orphanLocal} orphan local file{orphanLocal === 1 ? '' : 's'} into{' '}
            <code>storage/quarantine/</code> and permanently deletes {orphanGridfs} orphan
            GridFS file{orphanGridfs === 1 ? '' : 's'}. Missing copies are left untouched.
            This cannot be undone.
          </>
        }
        confirmLabel="Apply cleanup"
        tone="danger"
        pending={requestPending === 'apply'}
        error={applyDialogError}
        onConfirm={() => void handleApplyConfirm()}
        onCancel={() => {
          if (requestPending !== 'apply') {
            setApplyDialogOpen(false);
            setApplyDialogError(null);
          }
        }}
      />
    </div>
  );
}
