import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../src/App';
import type { SettingsStatus } from '../src/api/settings';
import type { ReconcileReport } from '../src/api/storage';
import {
  createSseStream,
  jsonResponse,
  parseBody,
  renderWithProviders,
} from './testUtils';

const EMAIL = 'owner@example.com';
const CHECKED_AT = '2026-12-30T10:00:00.000Z';

function makeStatus(version = '2026.01.01'): SettingsStatus {
  return {
    ytDlp: {
      available: true,
      version,
      error: null,
      checkedAt: CHECKED_AT,
    },
    storage: {
      local: {
        audioBytes: 1_572_864,
        coverBytes: 262_144,
        totalBytes: 1_835_008,
        audioFiles: 2,
        coverFiles: 1,
      },
      gridfs: {
        audioBytes: 1_048_576,
        coverBytes: 131_072,
        totalBytes: 1_179_648,
        audioFiles: 1,
        coverFiles: 1,
      },
      tracks: {
        total: 3,
        byState: { local_only: 1, synced: 1, db_only: 1 },
      },
    },
  };
}

function makeReport(): ReconcileReport {
  return {
    scannedAt: CHECKED_AT,
    trackCount: 2,
    scanned: {
      localAudioFiles: 2,
      localCoverFiles: 1,
      gridfsAudioFiles: 1,
      gridfsCoverFiles: 1,
    },
    orphans: {
      local: [{ kind: 'audio', file: 'orphan-audio.mp3', sizeBytes: 4096 }],
      gridfs: [
        { kind: 'cover', id: 'grid-cover-1', filename: 'orphan-cover.webp', sizeBytes: 2048 },
      ],
    },
    missing: {
      local: [{ kind: 'audio', trackId: 'track-missing', file: 'missing-audio.mp3' }],
      gridfs: [],
    },
    summary: { orphanLocal: 1, orphanGridfs: 1, missingLocal: 1, missingGridfs: 0 },
  };
}

function sessionOverview() {
  return { devices: [], sessions: [] };
}

describe('settings maintenance panels', () => {
  it('shows yt-dlp version, storage usage, and updates yt-dlp with output', async () => {
    const user = userEvent.setup();
    let version = '2026.01.01';
    let statusFetches = 0;
    let updateBodySeen = false;

    const fetchMock = vi.fn(async (input: string, init?: RequestInit): Promise<Response> => {
      const method = init?.method ?? 'GET';
      if (input === '/api/v1/auth/me') return jsonResponse({ email: EMAIL });
      if (input === '/api/v1/auth/sessions' && method === 'GET') {
        return jsonResponse(sessionOverview());
      }
      if (input === '/api/v1/settings/status' && method === 'GET') {
        statusFetches += 1;
        return jsonResponse(makeStatus(version));
      }
      if (input === '/api/v1/settings/yt-dlp/update' && method === 'POST') {
        updateBodySeen = true;
        version = '2026.02.02';
        return jsonResponse({
          success: true,
          exitCode: 0,
          output: 'Current version: 2026.01.01\nUpdated yt-dlp to 2026.02.02',
          version,
          available: true,
          checkedAt: CHECKED_AT,
        });
      }
      throw new Error(`Unexpected request: ${method} ${input}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    renderWithProviders(<AppRoutes />, { route: '/settings' });

    const tablist = await screen.findByRole('tablist', { name: 'Settings sections' });
    expect(within(tablist).getAllByRole('tab')).toHaveLength(3);
    expect(within(tablist).getByRole('tab', { name: 'Profile' })).toHaveAttribute(
      'aria-selected',
      'true',
    );
    expect(within(tablist).getByRole('tab', { name: 'Storage' })).toBeInTheDocument();
    expect(within(tablist).getByRole('tab', { name: 'Sessions' })).toBeInTheDocument();
    const profilePanel = screen.getByRole('tabpanel', { name: 'Profile' });
    expect(await within(profilePanel).findByText(EMAIL)).toBeInTheDocument();

    await user.click(within(tablist).getByRole('tab', { name: 'Storage' }));
    expect(await screen.findByText('yt-dlp 2026.01.01')).toBeInTheDocument();

    const storageSection = screen.getByRole('region', { name: 'Storage usage' });
    expect(within(storageSection).getByText('Local disk')).toBeInTheDocument();
    expect(within(storageSection).getByText('1.8 MB')).toBeInTheDocument();
    expect(within(storageSection).getByText('MongoDB GridFS')).toBeInTheDocument();
    expect(within(storageSection).getByText('1.1 MB')).toBeInTheDocument();
    expect(within(storageSection).getByText('Tracks by state')).toBeInTheDocument();
    const localOnlyRow = within(storageSection).getByText('Local only').closest('li')!;
    expect(within(localOnlyRow).getByText('1')).toBeInTheDocument();
    expect(storageSection).toHaveTextContent('3');

    await user.click(screen.getByRole('button', { name: 'Update yt-dlp' }));

    await waitFor(() => expect(updateBodySeen).toBe(true));
    expect(await screen.findByText('yt-dlp updated to 2026.02.02.')).toBeInTheDocument();
    expect(screen.getByLabelText('yt-dlp update output')).toHaveTextContent(
      'Updated yt-dlp to 2026.02.02',
    );
    expect(await screen.findByText('yt-dlp 2026.02.02')).toBeInTheDocument();
    await waitFor(() => expect(statusFetches).toBeGreaterThanOrEqual(2));
  });

  it('scans for storage issues, asks for confirmation, and applies cleanup', async () => {
    const user = userEvent.setup();
    const scanStream = createSseStream();
    const applyStream = createSseStream();
    const reconcileBodies: unknown[] = [];
    const openedStreams: string[] = [];
    let statusFetches = 0;

    const fetchMock = vi.fn(async (input: string, init?: RequestInit): Promise<Response> => {
      const method = init?.method ?? 'GET';
      if (input === '/api/v1/auth/me') return jsonResponse({ email: EMAIL });
      if (input === '/api/v1/auth/sessions' && method === 'GET') {
        return jsonResponse(sessionOverview());
      }
      if (input === '/api/v1/settings/status' && method === 'GET') {
        statusFetches += 1;
        return jsonResponse(makeStatus());
      }
      if (input === '/api/v1/storage/reconcile' && method === 'POST') {
        const body = parseBody<{ apply?: boolean }>(init);
        reconcileBodies.push(body);
        return jsonResponse(
          { jobId: body.apply === true ? 'job-apply' : 'job-scan' },
          202,
        );
      }
      if (input === '/api/v1/jobs/job-scan/events') {
        openedStreams.push('job-scan');
        return scanStream.response;
      }
      if (input === '/api/v1/jobs/job-apply/events') {
        openedStreams.push('job-apply');
        return applyStream.response;
      }
      if (input === '/api/v1/jobs/job-scan' && method === 'GET') {
        return jsonResponse({
          job: {
            id: 'job-scan',
            type: 'reconcile',
            status: 'completed',
            stage: 'scanning',
            progress: 100,
            message: 'Found 3 storage issues',
            trackId: null,
            result: {
              apply: false,
              report: makeReport(),
              actions: { quarantinedLocal: [], deletedGridfs: [], errors: [] },
            },
            error: null,
            createdAt: CHECKED_AT,
            startedAt: CHECKED_AT,
            finishedAt: CHECKED_AT,
          },
        });
      }
      if (input === '/api/v1/jobs/job-apply' && method === 'GET') {
        return jsonResponse({
          job: {
            id: 'job-apply',
            type: 'reconcile',
            status: 'completed',
            stage: 'applying',
            progress: 100,
            message: 'Cleaned up 2 of 2 orphan files',
            trackId: null,
            result: {
              apply: true,
              report: makeReport(),
              actions: {
                quarantinedLocal: [
                  {
                    kind: 'audio',
                    file: 'orphan-audio.mp3',
                    sizeBytes: 4096,
                    quarantineFile: 'quarantine/tracks/orphan-audio.mp3',
                  },
                ],
                deletedGridfs: [{ kind: 'cover', id: 'grid-cover-1' }],
                errors: [],
              },
            },
            error: null,
            createdAt: CHECKED_AT,
            startedAt: CHECKED_AT,
            finishedAt: CHECKED_AT,
          },
        });
      }
      throw new Error(`Unexpected request: ${method} ${input}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    renderWithProviders(<AppRoutes />, { route: '/settings' });
    await user.click(await screen.findByRole('tab', { name: 'Storage' }));
    await screen.findByText('yt-dlp 2026.01.01');
    const initialStatusFetches = statusFetches;

    await user.click(screen.getByRole('button', { name: 'Run reconciliation scan' }));
    await waitFor(() => expect(openedStreams).toContain('job-scan'));
    expect(reconcileBodies).toEqual([{ apply: false }]);
    expect(
      await screen.findByRole('progressbar', { name: 'Reconciliation progress' }),
    ).toHaveAttribute('aria-valuenow', '0');

    await act(async () => {
      scanStream.send('downloading', {
        jobId: 'job-scan',
        stage: 'scanning',
        progress: 35,
        message: 'Scanning local storage and GridFS',
      });
    });
    expect(await screen.findByText('35%')).toBeInTheDocument();
    expect(screen.getByText(/Scanning local storage and GridFS/)).toBeInTheDocument();

    await act(async () => {
      scanStream.send('completed', { jobId: 'job-scan', stage: 'completed', progress: 100 });
    });

    const reportSection = await screen.findByRole('region', {
      name: 'Reconciliation report',
    });
    expect(within(reportSection).getByText('Reconciliation report')).toBeInTheDocument();
    expect(
      within(reportSection).getByRole('list', { name: 'Orphan local files' }),
    ).toHaveTextContent('orphan-audio.mp3');
    expect(
      within(reportSection).getByRole('list', { name: 'Orphan GridFS files' }),
    ).toHaveTextContent('orphan-cover.webp');
    const missingLocal = within(reportSection).getByRole('list', {
      name: 'Missing local copies',
    });
    expect(missingLocal).toHaveTextContent('missing-audio.mp3');
    expect(missingLocal).toHaveTextContent('track-missing');

    const applyButton = within(reportSection).getByRole('button', { name: 'Apply cleanup' });
    await user.click(applyButton);
    let dialog = screen.getByRole('dialog', { name: 'Apply reconciliation cleanup?' });
    expect(dialog).toHaveTextContent('1 orphan local file');
    expect(dialog).toHaveTextContent('1 orphan GridFS file');
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    expect(screen.queryByRole('dialog', { name: 'Apply reconciliation cleanup?' })).not.toBeInTheDocument();
    expect(reconcileBodies).toEqual([{ apply: false }]);

    await user.click(applyButton);
    dialog = screen.getByRole('dialog', { name: 'Apply reconciliation cleanup?' });
    await user.click(within(dialog).getByRole('button', { name: 'Apply cleanup' }));

    await waitFor(() => expect(openedStreams).toContain('job-apply'));
    expect(reconcileBodies).toEqual([{ apply: false }, { apply: true }]);
    expect(
      screen.queryByRole('dialog', { name: 'Apply reconciliation cleanup?' }),
    ).not.toBeInTheDocument();

    await act(async () => {
      applyStream.send('downloading', {
        jobId: 'job-apply',
        stage: 'applying',
        progress: 50,
        message: 'Cleaned up 1 of 2 orphan files',
      });
    });
    expect(await screen.findByText('50%')).toBeInTheDocument();
    expect(screen.getByText(/Cleaned up 1 of 2 orphan files/)).toBeInTheDocument();

    await act(async () => {
      applyStream.send('completed', { jobId: 'job-apply', stage: 'completed', progress: 100 });
    });

    const cleanupSection = await screen.findByRole('region', {
      name: 'Reconciliation cleanup result',
    });
    expect(within(cleanupSection).getByText('Cleanup applied')).toBeInTheDocument();
    expect(cleanupSection).toHaveTextContent('1 local file quarantined');
    expect(cleanupSection).toHaveTextContent('1 GridFS file deleted');
    expect(
      within(cleanupSection).getByRole('list', { name: 'Quarantined files' }),
    ).toHaveTextContent('orphan-audio.mp3 → quarantine/tracks/orphan-audio.mp3');
    expect(
      within(cleanupSection).getByRole('list', { name: 'Deleted GridFS files' }),
    ).toHaveTextContent('grid-cover-1');
    expect(screen.getByText('Report before cleanup')).toBeInTheDocument();
    await waitFor(() => expect(statusFetches).toBeGreaterThan(initialStatusFetches));
  });
});
