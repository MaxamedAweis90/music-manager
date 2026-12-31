import { useQueryClient } from '@tanstack/react-query';
import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { authApi, authKeys, useSessionsQuery } from '../../api/auth';
import type { DeviceDTO, SessionDTO } from '../../api/auth';
import { cx } from '../../lib/cx';
import { setAuthNotice } from '../../lib/authNotice';
import { getErrorMessage } from '../../lib/errors';
import {
  formatDate,
  formatDateTime,
  formatIp,
  formatRelativeTime,
} from '../../lib/format';
import { ConfirmAction } from '../ConfirmAction';
import { Skeleton } from '../Skeleton';
import { actionButtonClass, Alert, Badge, Button, inputClass } from '../ui';

export function DevicesPanel() {
  const query = useSessionsQuery();
  const queryClient = useQueryClient();
  const navigate = useNavigate();

  const [busy, setBusy] = useState<string | null>(null);
  const [actionError, setActionError] = useState<string | null>(null);
  const [statusMessage, setStatusMessage] = useState<string | null>(null);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [nameDraft, setNameDraft] = useState('');
  const [renameError, setRenameError] = useState<string | null>(null);

  async function runAction(key: string, action: () => Promise<void>): Promise<void> {
    setBusy(key);
    setActionError(null);
    setStatusMessage(null);
    try {
      await action();
    } catch (err) {
      setActionError(getErrorMessage(err));
    } finally {
      setBusy(null);
    }
  }

  function handleLoggedOut(notice: string): void {
    setAuthNotice(notice);
    queryClient.setQueryData(authKeys.me, null);
    queryClient.removeQueries({ queryKey: authKeys.sessions, exact: true });
    navigate('/login', { replace: true, state: { notice } });
  }

  async function openRename(device: DeviceDTO): Promise<void> {
    setEditingId(device.id);
    setNameDraft(device.name);
    setRenameError(null);
    setActionError(null);
    setStatusMessage(null);
  }

  function cancelRename(): void {
    setEditingId(null);
    setNameDraft('');
    setRenameError(null);
  }

  async function submitRename(event: FormEvent<HTMLFormElement>, device: DeviceDTO): Promise<void> {
    event.preventDefault();
    const trimmed = nameDraft.trim();
    if (!trimmed) {
      setRenameError('Enter a device name.');
      return;
    }
    if (trimmed.length > 80) {
      setRenameError('Use 80 characters or fewer.');
      return;
    }
    if (trimmed === device.name) {
      cancelRename();
      return;
    }
    setRenameError(null);
    await runAction(`rename:${device.id}`, async () => {
      await authApi.updateDevice(device.id, { name: trimmed });
      await queryClient.invalidateQueries({ queryKey: authKeys.sessions, exact: true });
      setEditingId(null);
      setNameDraft('');
    });
  }

  async function handleSetMain(device: DeviceDTO): Promise<void> {
    await runAction(`main:${device.id}`, async () => {
      await authApi.updateDevice(device.id, { isMain: true });
      await queryClient.invalidateQueries({ queryKey: authKeys.sessions, exact: true });
      setStatusMessage(`${device.name} is now the main device.`);
    });
  }

  async function handleForget(device: DeviceDTO): Promise<void> {
    await runAction(`forget:${device.id}`, async () => {
      const result = await authApi.revokeDevice(device.id);
      if (result.loggedOut) {
        handleLoggedOut('This device was forgotten and signed out.');
        return;
      }
      await queryClient.invalidateQueries({ queryKey: authKeys.sessions, exact: true });
      setStatusMessage(`Forgot ${device.name} and signed out its sessions.`);
    });
  }

  async function handleRevokeSession(session: SessionDTO): Promise<void> {
    await runAction(`revoke:${session.id}`, async () => {
      const result = await authApi.revokeSession(session.id);
      if (result.loggedOut) {
        handleLoggedOut('Session ended.');
        return;
      }
      await queryClient.invalidateQueries({ queryKey: authKeys.sessions, exact: true });
      setStatusMessage(`Revoked the session on ${session.deviceName}.`);
    });
  }

  async function handleRevokeOthers(): Promise<void> {
    await runAction('others', async () => {
      const result = await authApi.revokeOtherSessions();
      await queryClient.invalidateQueries({ queryKey: authKeys.sessions, exact: true });
      setStatusMessage(
        result.revoked === 0
          ? 'No other sessions were active.'
          : `Signed out ${result.revoked} other session${result.revoked === 1 ? '' : 's'}.`,
      );
    });
  }

  if (query.isPending) {
    return (
      <div
        role="status"
        aria-label="Loading devices and sessions"
        className="uw-glass divide-y divide-white/[0.06] rounded-panel px-4 py-2 sm:px-5"
      >
        <span className="sr-only">Loading devices and sessions…</span>
        <div aria-hidden="true">
          {[0, 1, 2].map((index) => (
            <div
              key={index}
              className="flex flex-col gap-3 py-4 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0 flex-1 space-y-2">
                <Skeleton className="h-3.5 w-40 max-w-full rounded-full" />
                <Skeleton className="h-2.5 w-56 max-w-full rounded-full" />
              </div>
              <Skeleton className="h-9 w-24 shrink-0 rounded-full" />
            </div>
          ))}
        </div>
      </div>
    );
  }

  if (query.isError) {
    return (
      <div className="space-y-3">
        <Alert tone="error">
          Couldn&apos;t load devices and sessions. {getErrorMessage(query.error)}
        </Alert>
        <Button
          variant="secondary"
          onClick={() => void query.refetch()}
          pending={query.isFetching}
        >
          Try again
        </Button>
      </div>
    );
  }

  const { devices, sessions } = query.data;
  const otherSessionCount = sessions.filter((session) => !session.current).length;

  return (
    <div className="space-y-7">
      {actionError ? <Alert tone="error">{actionError}</Alert> : null}
      {statusMessage && !actionError ? <Alert tone="success">{statusMessage}</Alert> : null}

      <section aria-labelledby="saved-devices-heading" className="space-y-3">
        <div>
          <h3 id="saved-devices-heading" className="font-display text-lg font-semibold tracking-[-0.025em] text-ink">
            Saved devices
          </h3>
          <p className="mt-1 max-w-2xl text-xs leading-relaxed text-muted">
            Trusted browsers skip email codes for 90 days. Up to 5.
          </p>
        </div>

        {devices.length === 0 ? (
          <div className="rounded-panel border border-dashed border-white/15 bg-white/[0.025] p-5 text-sm leading-relaxed text-muted">
            No saved devices yet.
          </div>
        ) : (
          <ul className="uw-glass divide-y divide-white/[0.08] overflow-hidden rounded-panel">
            {devices.map((device) => {
              const isEditing = editingId === device.id;
              const renamePending = busy === `rename:${device.id}`;
              return (
                <li key={device.id} className="p-4 sm:p-5">
                  <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                    <div className="min-w-0 flex-1 space-y-2">
                      {isEditing ? (
                        <form
                          onSubmit={(event) => void submitRename(event, device)}
                          noValidate
                          className="flex flex-wrap items-start gap-2"
                        >
                          <div className="min-w-0">
                            <label htmlFor={`device-name-${device.id}`} className="sr-only">
                              Name for {device.name}
                            </label>
                            <input
                              id={`device-name-${device.id}`}
                              value={nameDraft}
                              onChange={(event) => setNameDraft(event.target.value)}
                              maxLength={80}
                              autoFocus
                              className={cx(inputClass, 'min-h-9 w-56 py-1.5 text-sm')}
                              aria-invalid={Boolean(renameError)}
                            />
                          </div>
                          <Button type="submit" size="sm" pending={renamePending}>
                            Save name
                          </Button>
                          <Button
                            type="button"
                            size="sm"
                            variant="ghost"
                            onClick={cancelRename}
                            disabled={renamePending}
                          >
                            Cancel
                          </Button>
                        </form>
                      ) : (
                        <div className="flex flex-wrap items-center gap-2">
                          <p
                            className="font-medium text-ink"
                            title={device.userAgent || undefined}
                          >
                            {device.name}
                          </p>
                          {device.isMain ? <Badge tone="signal">Main device</Badge> : null}
                          {device.current ? <Badge tone="spruce">This device</Badge> : null}
                          {device.saved ? <Badge tone="outline">Saved</Badge> : null}
                        </div>
                      )}

                      {renameError && isEditing ? (
                        <p role="alert" className="text-xs font-medium text-danger">
                          {renameError}
                        </p>
                      ) : null}

                      <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted">
                        <span>{formatIp(device.ip)}</span>
                        <span title={formatDateTime(device.lastSeenAt)}>
                          Last active {formatRelativeTime(device.lastSeenAt)}
                        </span>
                        <span title={formatDateTime(device.createdAt)}>
                          Saved {formatDate(device.createdAt)}
                        </span>
                      </div>
                    </div>

                    {!isEditing ? (
                      <div className="flex shrink-0 flex-wrap items-center gap-1 sm:justify-end">
                        <button
                          type="button"
                          onClick={() => void openRename(device)}
                          aria-label={`Rename ${device.name}`}
                          className={actionButtonClass}
                        >
                          Rename
                        </button>
                        {!device.isMain ? (
                          <button
                            type="button"
                            onClick={() => void handleSetMain(device)}
                            disabled={busy === `main:${device.id}`}
                            aria-label={`Set ${device.name} as main device`}
                            className={actionButtonClass}
                          >
                            {busy === `main:${device.id}` ? 'Saving…' : 'Set as main'}
                          </button>
                        ) : null}
                        <ConfirmAction
                          label="Forget"
                          confirmLabel="Forget device"
                          prompt={
                            device.current
                              ? 'Forget this device and sign out here?'
                              : 'Forget this device?'
                          }
                          tone="danger"
                          triggerAriaLabel={`Forget ${device.name}`}
                          confirmAriaLabel={`Confirm forgetting ${device.name}`}
                          cancelAriaLabel={`Cancel forgetting ${device.name}`}
                          pending={busy === `forget:${device.id}`}
                          onConfirm={() => void handleForget(device)}
                        />
                      </div>
                    ) : null}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <section aria-labelledby="active-sessions-heading" className="space-y-3">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h3 id="active-sessions-heading" className="font-display text-lg font-semibold tracking-[-0.025em] text-ink">
              Active sessions
            </h3>
            <p className="mt-1 max-w-2xl text-xs leading-relaxed text-muted">
              Revoke any browser you no longer use. Unsaved sessions end after 12 hours.
            </p>
          </div>
          {otherSessionCount > 0 ? (
            <ConfirmAction
              label="Sign out other sessions"
              confirmLabel="Sign out others"
              prompt="Sign out every other session?"
              tone="danger"
              pending={busy === 'others'}
              onConfirm={() => void handleRevokeOthers()}
            />
          ) : null}
        </div>

        {sessions.length === 0 ? (
          <div className="rounded-panel border border-dashed border-white/15 bg-white/[0.025] p-5 text-sm text-muted">
            No active sessions.
          </div>
        ) : (
          <ul className="uw-glass divide-y divide-white/[0.08] overflow-hidden rounded-panel">
            {sessions.map((session) => (
              <li key={session.id} className="p-4 sm:p-5">
                <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
                  <div className="min-w-0 flex-1 space-y-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <p
                        className="font-medium text-ink"
                        title={session.userAgent || undefined}
                      >
                        {session.deviceName}
                      </p>
                      {session.current ? <Badge tone="spruce">This device</Badge> : null}
                      {session.saved ? (
                        <Badge tone="outline">Saved</Badge>
                      ) : (
                        <Badge tone="neutral">One-time session</Badge>
                      )}
                    </div>

                    <div className="flex flex-wrap gap-x-3 gap-y-1 text-xs text-muted">
                      <span>{formatIp(session.ip)}</span>
                      <span title={formatDateTime(session.lastSeenAt)}>
                        Last active {formatRelativeTime(session.lastSeenAt)}
                      </span>
                      <span title={formatDateTime(session.createdAt)}>
                        Started {formatDate(session.createdAt)}
                      </span>
                      <span title={formatDateTime(session.expiresAt)}>
                        Expires {formatDate(session.expiresAt)}
                      </span>
                    </div>

                    <p
                      className="truncate text-[0.7rem] text-muted/75"
                      title={session.userAgent || undefined}
                    >
                      {session.userAgent || 'Unknown browser'}
                    </p>
                  </div>

                  {!session.current ? (
                    <div className="flex shrink-0 flex-wrap items-center gap-1 sm:justify-end">
                      <ConfirmAction
                        label="Revoke"
                        confirmLabel="Revoke session"
                        prompt="Revoke this session?"
                        tone="danger"
                        triggerAriaLabel={`Revoke session on ${session.deviceName}`}
                        confirmAriaLabel={`Confirm revoking session on ${session.deviceName}`}
                        cancelAriaLabel={`Cancel revoking session on ${session.deviceName}`}
                        pending={busy === `revoke:${session.id}`}
                        onConfirm={() => void handleRevokeSession(session)}
                      />
                    </div>
                  ) : null}
                </div>
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}
