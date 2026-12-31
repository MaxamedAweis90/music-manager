import { useSettingsStatusQuery } from '../../api/settings';
import { getErrorMessage } from '../../lib/errors';
import { formatFileSize } from '../../lib/format';
import { STORAGE_STATE_INFO } from '../../lib/storage';
import { Skeleton } from '../Skeleton';
import { Alert, Button } from '../ui';

function UsageCard({
  title,
  totalLabel,
  details,
  filesLabel,
}: {
  title: string;
  totalLabel: string;
  details: string;
  filesLabel: string;
}) {
  return (
    <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
      <h3 className="text-xs font-semibold uppercase tracking-[0.12em] text-muted/75">
        {title}
      </h3>
      <p className="mt-2 font-display text-2xl font-semibold tracking-[-0.03em] text-ink">
        {totalLabel}
      </p>
      <p className="mt-1.5 text-xs leading-relaxed text-muted">{details}</p>
      <p className="mt-1 text-xs text-muted/75">{filesLabel}</p>
    </div>
  );
}

export function StorageSummaryPanel() {
  const statusQuery = useSettingsStatusQuery();

  if (statusQuery.isPending) {
    return (
      <div role="status" aria-label="Loading storage usage" className="space-y-3">
        <span className="sr-only">Measuring storage usage…</span>
        <div aria-hidden="true" className="grid gap-3 sm:grid-cols-3">
          {[0, 1, 2].map((index) => (
            <div
              key={index}
              className="rounded-2xl border border-white/8 bg-white/[0.025] p-4"
            >
              <Skeleton className="h-2.5 w-20 rounded-full" />
              <Skeleton className="mt-3 h-7 w-24 rounded-full" />
              <Skeleton className="mt-3 h-2.5 w-full rounded-full" />
              <Skeleton className="mt-1.5 h-2.5 w-2/3 rounded-full" />
            </div>
          ))}
        </div>
        <div aria-hidden="true" className="flex justify-end">
          <Skeleton className="h-9 w-28 rounded-full" />
        </div>
      </div>
    );
  }

  if (statusQuery.isError) {
    return (
      <div className="space-y-3">
        <Alert tone="error">
          Couldn&apos;t load storage usage. {getErrorMessage(statusQuery.error)}
        </Alert>
        <Button
          variant="secondary"
          onClick={() => void statusQuery.refetch()}
          pending={statusQuery.isFetching}
        >
          Try again
        </Button>
      </div>
    );
  }

  const { storage } = statusQuery.data;
  const states = ['local_only', 'synced', 'db_only'] as const;

  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-3">
        <UsageCard
          title="Local disk"
          totalLabel={formatFileSize(storage.local.totalBytes)}
          details={`Audio ${formatFileSize(storage.local.audioBytes)} · covers ${formatFileSize(storage.local.coverBytes)}`}
          filesLabel={`${storage.local.audioFiles} audio file${storage.local.audioFiles === 1 ? '' : 's'} · ${storage.local.coverFiles} cover file${storage.local.coverFiles === 1 ? '' : 's'}`}
        />
        <UsageCard
          title="MongoDB GridFS"
          totalLabel={formatFileSize(storage.gridfs.totalBytes)}
          details={`Audio ${formatFileSize(storage.gridfs.audioBytes)} · covers ${formatFileSize(storage.gridfs.coverBytes)}`}
          filesLabel={`${storage.gridfs.audioFiles} audio file${storage.gridfs.audioFiles === 1 ? '' : 's'} · ${storage.gridfs.coverFiles} cover file${storage.gridfs.coverFiles === 1 ? '' : 's'}`}
        />
        <div className="rounded-2xl border border-white/10 bg-white/[0.03] p-4">
          <h3 className="text-xs font-semibold uppercase tracking-[0.12em] text-muted/75">
            Tracks by state
          </h3>
          <p className="mt-2 font-display text-2xl font-semibold tracking-[-0.03em] text-ink">
            {storage.tracks.total}
          </p>
          <ul className="mt-2 space-y-1.5 text-xs text-muted">
            {states.map((state) => (
              <li key={state} className="flex items-center justify-between gap-2">
                <span className="inline-flex items-center gap-2">
                  <span
                    aria-hidden="true"
                    className={`h-1.5 w-1.5 rounded-full ${STORAGE_STATE_INFO[state].dotClass}`}
                  />
                  {STORAGE_STATE_INFO[state].label}
                </span>
                <span className="font-semibold tabular-nums text-rose-soft/90">
                  {storage.tracks.byState[state] ?? 0}
                </span>
              </li>
            ))}
          </ul>
        </div>
      </div>
      <div className="flex justify-end">
        <Button
          size="sm"
          variant="ghost"
          onClick={() => void statusQuery.refetch()}
          pending={statusQuery.isFetching}
        >
          Refresh usage
        </Button>
      </div>
    </div>
  );
}
