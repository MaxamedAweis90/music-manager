import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../src/App';
import type { TrackDTO, TrackStorageState } from '../src/api/tracks';
import {
  createSseStream,
  errorResponse,
  jsonResponse,
  parseBody,
  renderWithProviders,
} from './testUtils';

const EMAIL = 'owner@example.com';
const CREATED_AT = '2026-12-30T10:00:00.000Z';

function makeTrack(
  id: string,
  title: string,
  storageState: TrackStorageState,
): TrackDTO {
  return {
    id,
    title,
    artist: 'The Waves',
    album: 'Mock Sessions',
    durationSec: 180,
    format: 'opus',
    bitrateKbps: 96,
    sizeBytes: 2_000_000,
    sha256: 'b'.repeat(64),
    sourceUrl: `https://www.youtube.com/watch?v=${id}`,
    sourceId: id,
    preset: 'opus_96',
    storageState,
    categoryIds: [],
    hasCover: false,
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
  };
}

describe('bulk storage actions', () => {
  it('selects tracks, submits a bulk push job, shows progress/failures, and refreshes the library', async () => {
    const user = userEvent.setup();
    const sse = createSseStream();
    let sseOpened = false;
    let jobFinished = false;
    let bulkBody: unknown = null;
    let trackFetchCount = 0;

    const fetchMock = vi.fn(async (input: string, init?: RequestInit): Promise<Response> => {
      const method = init?.method ?? 'GET';
      if (input === '/api/v1/auth/me') return jsonResponse({ email: EMAIL });
      if (input === '/api/v1/categories' && method === 'GET') {
        return jsonResponse({ items: [] });
      }
      if (input.startsWith('/api/v1/tracks?') && method === 'GET') {
        trackFetchCount += 1;
        return jsonResponse({
          items: [
            makeTrack('t1', 'Alpha Signal', jobFinished ? 'synced' : 'local_only'),
            makeTrack('t2', 'Beta Signal', 'local_only'),
            makeTrack('t3', 'Gamma Signal', 'db_only'),
          ],
          nextCursor: null,
        });
      }
      if (input === '/api/v1/storage/bulk' && method === 'POST') {
        bulkBody = parseBody(init);
        return jsonResponse({ jobId: 'job-bulk' }, 202);
      }
      if (input === '/api/v1/jobs/job-bulk/events') {
        sseOpened = true;
        return sse.response;
      }
      if (input === '/api/v1/jobs/job-bulk' && method === 'GET') {
        return jsonResponse({
          job: {
            id: 'job-bulk',
            type: 'bulk_sync',
            status: 'completed',
            stage: 'processing',
            progress: 100,
            message: 'Processed 2 of 2 (1 succeeded, 1 failed)',
            trackId: null,
            result: {
              action: 'push',
              total: 2,
              succeeded: 1,
              failed: 1,
              skipped: 0,
              entries: [
                { trackId: 't1', status: 'succeeded', storageState: 'synced' },
                {
                  trackId: 't2',
                  status: 'failed',
                  error: { code: 'GRIDFS_UPLOAD_FAILED', message: 'GridFS upload failed' },
                },
              ],
            },
            error: null,
            createdAt: CREATED_AT,
            startedAt: CREATED_AT,
            finishedAt: CREATED_AT,
          },
        });
      }
      throw new Error(`Unexpected request: ${method} ${input}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    renderWithProviders(<AppRoutes />, { route: '/library' });
    expect(await screen.findByText('Alpha Signal')).toBeInTheDocument();
    const initialFetchCount = trackFetchCount;

    await user.click(screen.getByRole('checkbox', { name: 'Select Alpha Signal' }));
    await user.click(screen.getByRole('checkbox', { name: 'Select Beta Signal' }));
    expect(screen.getByText('2 selected')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Push selected' }));
    await waitFor(() => expect(sseOpened).toBe(true));
    expect(bulkBody).toEqual({ action: 'push', trackIds: ['t1', 't2'] });

    expect(
      await screen.findByRole('progressbar', { name: 'Bulk storage progress' }),
    ).toHaveAttribute('aria-valuenow', '0');

    await act(async () => {
      sse.send('downloading', {
        jobId: 'job-bulk',
        stage: 'processing',
        progress: 50,
        message: 'Processed 1 of 2 (1 succeeded, 0 failed)',
      });
    });
    expect(await screen.findByText('50%')).toBeInTheDocument();
    expect(screen.getByText(/Processed 1 of 2 \(1 succeeded, 0 failed\)/)).toBeInTheDocument();

    jobFinished = true;
    await act(async () => {
      sse.send('completed', { jobId: 'job-bulk', stage: 'completed', progress: 100 });
    });

    expect(await screen.findByText('Pushed to database')).toBeInTheDocument();
    expect(
      screen.getByText('1 of 2 tracks processed · 1 failed'),
    ).toBeInTheDocument();
    const failures = screen.getByRole('list', { name: 'Bulk storage failures' });
    expect(within(failures).getByText('Beta Signal')).toBeInTheDocument();
    expect(within(failures).getByText(/GridFS upload failed/)).toBeInTheDocument();

    await waitFor(() => expect(trackFetchCount).toBeGreaterThan(initialFetchCount));
    const alphaRow = screen.getByText('Alpha Signal').closest('li')!;
    expect(await within(alphaRow).findByText('Synced')).toBeInTheDocument();
    expect(screen.getByText('0 selected')).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Select Alpha Signal' })).not.toBeChecked();

    const notifications = screen.getByLabelText('Notifications');
    expect(
      within(notifications).getByText('Bulk storage finished with failures'),
    ).toBeInTheDocument();
  });

  it('shows API guard errors and leaves the selection intact', async () => {
    const user = userEvent.setup();
    let bulkBody: unknown = null;
    const fetchMock = vi.fn(async (input: string, init?: RequestInit): Promise<Response> => {
      const method = init?.method ?? 'GET';
      if (input === '/api/v1/auth/me') return jsonResponse({ email: EMAIL });
      if (input === '/api/v1/categories' && method === 'GET') {
        return jsonResponse({ items: [] });
      }
      if (input.startsWith('/api/v1/tracks?') && method === 'GET') {
        return jsonResponse({
          items: [makeTrack('t3', 'Gamma Signal', 'db_only')],
          nextCursor: null,
        });
      }
      if (input === '/api/v1/storage/bulk' && method === 'POST') {
        bulkBody = parseBody(init);
        return errorResponse(
          409,
          'NO_ELIGIBLE_TRACKS',
          'No selected tracks can push in their current storage state',
        );
      }
      throw new Error(`Unexpected request: ${method} ${input}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    renderWithProviders(<AppRoutes />, { route: '/library' });
    await screen.findByText('Gamma Signal');
    await user.click(screen.getByRole('checkbox', { name: 'Select Gamma Signal' }));
    await user.click(screen.getByRole('button', { name: 'Push selected' }));

    const bulkSection = screen.getByRole('region', { name: 'Bulk storage' });
    expect(
      await within(bulkSection).findByText(
        'No selected tracks can push in their current storage state',
      ),
    ).toBeInTheDocument();
    expect(bulkBody).toEqual({ action: 'push', trackIds: ['t3'] });
    expect(screen.getByText('1 selected')).toBeInTheDocument();
    expect(screen.getByRole('checkbox', { name: 'Select Gamma Signal' })).toBeChecked();
    expect(screen.queryByRole('progressbar', { name: 'Bulk storage progress' })).not.toBeInTheDocument();
    const notifications = screen.getByLabelText('Notifications');
    expect(within(notifications).getByText('Push selected failed')).toBeInTheDocument();
  });
});
