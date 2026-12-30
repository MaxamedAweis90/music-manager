import { useMutation, useQueryClient } from '@tanstack/react-query';
import { settingsApi, settingsKeys, useSettingsStatusQuery } from '../../api/settings';
import { getErrorMessage } from '../../lib/errors';
import { formatDateTime } from '../../lib/format';
import { Spinner } from '../icons';
import { Alert, Button } from '../ui';

export function ToolsPanel() {
  const queryClient = useQueryClient();
  const statusQuery = useSettingsStatusQuery();
  const updateMutation = useMutation({
    mutationFn: () => settingsApi.updateYtDlp(),
    onSuccess() {
      void queryClient.invalidateQueries({ queryKey: settingsKeys.status });
    },
  });

  if (statusQuery.isPending) {
    return (
      <div
        role="status"
        className="uw-glass flex items-center gap-2.5 rounded-panel px-5 py-6 text-sm text-muted"
      >
        <Spinner className="h-4 w-4" />
        Checking yt-dlp version…
      </div>
    );
  }

  if (statusQuery.isError) {
    return (
      <div className="space-y-3">
        <Alert tone="error">
          Couldn&apos;t load tool status. {getErrorMessage(statusQuery.error)}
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

  const info = statusQuery.data.ytDlp;
  const result = updateMutation.data;
  const updateError = updateMutation.isError
    ? getErrorMessage(updateMutation.error)
    : null;

  return (
    <div className="uw-glass rounded-panel p-5 sm:p-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          <p className="text-[0.68rem] font-semibold uppercase tracking-[0.12em] text-muted/75">
            Detected version
          </p>
          <p className="mt-1 font-display text-lg font-semibold tracking-[-0.02em] text-ink">
            {info.available && info.version
              ? `yt-dlp ${info.version}`
              : 'yt-dlp unavailable'}
          </p>
          {info.error ? (
            <p role="alert" className="mt-1 text-xs leading-relaxed text-danger">
              {info.error}
            </p>
          ) : (
            <p className="mt-1 text-xs text-muted">
              Checked {formatDateTime(info.checkedAt)}
            </p>
          )}
        </div>
        <Button
          variant="secondary"
          onClick={() => updateMutation.mutate()}
          pending={updateMutation.isPending}
          disabled={updateMutation.isPending}
        >
          Update yt-dlp
        </Button>
      </div>

      {updateError ? (
        <Alert tone="error" className="mt-4">
          {updateError}
        </Alert>
      ) : null}

      {result ? (
        <div className="mt-4 space-y-3">
          {result.success ? (
            <Alert tone="success">
              yt-dlp updated
              {result.version ? ` to ${result.version}` : ''}.
            </Alert>
          ) : (
            <Alert tone="error">
              yt-dlp update failed (exit code {result.exitCode}). Check the output below.
            </Alert>
          )}
          <div>
            <p className="text-xs font-semibold text-rose-soft/90">Command output</p>
            <pre
              aria-label="yt-dlp update output"
              className="mt-1.5 max-h-56 overflow-auto whitespace-pre-wrap rounded-xl border border-white/10 bg-black/35 p-3 text-xs leading-relaxed text-rose-soft/85"
            >
              {result.output || 'No output returned.'}
            </pre>
          </div>
        </div>
      ) : null}
    </div>
  );
}
