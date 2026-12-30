import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../src/App';
import {
  createSseStream,
  jsonResponse,
  parseBody,
  renderWithProviders,
} from './testUtils';

const EMAIL = 'owner@example.com';
const PLAYLIST_URL = 'https://www.youtube.com/playlist?list=PLfixture123';
const CREATED_AT = '2026-12-30T10:00:00.000Z';

function importedPlaylist() {
  return {
    id: 'p1',
    name: 'Road Mix',
    description: `Imported from ${PLAYLIST_URL}`,
    trackIds: ['track-a'],
    trackCount: 1,
    createdAt: CREATED_AT,
    updatedAt: CREATED_AT,
  };
}

const previewEntries = {
  title: 'Road Mix',
  entries: [
    {
      index: 0,
      url: 'https://www.youtube.com/watch?v=track-a',
      sourceId: 'track-a',
      title: 'First Signal',
    },
    {
      index: 1,
      url: 'https://www.youtube.com/watch?v=track-b',
      sourceId: 'track-b',
      title: 'Unavailable Signal',
    },
    {
      index: 2,
      url: null,
      sourceId: null,
      title: 'Broken Entry',
    },
  ],
};

describe('playlist import', () => {
  it('validates the URL, previews entries, lets user select manually, and imports selected entries', async () => {
    const user = userEvent.setup();
    const sse = createSseStream();
    let sseOpened = false;
    let importFinished = false;
    let importBody: unknown = null;
    let previewBody: unknown = null;

    const fetchMock = vi.fn(async (input: string, init?: RequestInit): Promise<Response> => {
      const method = init?.method ?? 'GET';
      if (input === '/api/v1/auth/me') return jsonResponse({ email: EMAIL });
      if (input === '/api/v1/playlists' && method === 'GET') {
        return jsonResponse({ items: importFinished ? [importedPlaylist()] : [] });
      }
      if (input === '/api/v1/playlists/p1' && method === 'GET') {
        return jsonResponse({ playlist: importedPlaylist(), tracks: [] });
      }
      if (input === '/api/v1/playlists/import/preview' && method === 'POST') {
        previewBody = parseBody(init);
        return jsonResponse(previewEntries);
      }
      if (input === '/api/v1/playlists/import' && method === 'POST') {
        importBody = parseBody(init);
        return jsonResponse({ jobId: 'job-pl' }, 202);
      }
      if (input === '/api/v1/jobs/job-pl/events') {
        sseOpened = true;
        return sse.response;
      }
      if (input === '/api/v1/jobs/job-pl' && method === 'GET') {
        return jsonResponse({
          job: {
            id: 'job-pl',
            type: 'import_playlist',
            status: 'completed',
            stage: 'importing',
            progress: 100,
            message: 'Finished: 1 imported, 1 failed, 1 skipped',
            trackId: null,
            result: {
              playlistId: 'p1',
              playlistTitle: 'Road Mix',
              sourceUrl: PLAYLIST_URL,
              total: 3,
              imported: 1,
              failed: 1,
              skipped: 1,
              entries: [
                {
                  index: 0,
                  url: 'https://www.youtube.com/watch?v=track-a',
                  sourceId: 'track-a',
                  title: 'First Signal',
                  status: 'imported',
                  trackId: 'track-a',
                  jobId: 'child-1',
                },
                {
                  index: 1,
                  url: 'https://www.youtube.com/watch?v=track-b',
                  sourceId: 'track-b',
                  title: 'Unavailable Signal',
                  status: 'failed',
                  jobId: 'child-2',
                  error: 'Video unavailable',
                },
                {
                  index: 2,
                  url: null,
                  sourceId: null,
                  title: 'Broken Entry',
                  status: 'skipped',
                  error: 'Unsupported or missing entry URL',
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

    renderWithProviders(<AppRoutes />, { route: '/playlists' });
    expect(await screen.findByRole('heading', { name: 'No playlists yet' })).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Import playlist' }));
    const dialog = screen.getByRole('dialog', { name: 'Import playlist' });
    const urlInput = within(dialog).getByLabelText('Playlist URL');

    // Invalid URL → preview shows validation error.
    await user.type(urlInput, 'https://example.com/playlist?list=nope');
    await user.click(within(dialog).getByRole('button', { name: 'Preview entries' }));
    expect(
      await within(dialog).findByText('Only YouTube links are supported.'),
    ).toBeInTheDocument();
    expect(previewBody).toBeNull();
    expect(importBody).toBeNull();

    // Valid URL → preview entries.
    await user.clear(urlInput);
    await user.type(urlInput, PLAYLIST_URL);
    await user.click(within(dialog).getByRole('button', { name: 'Preview entries' }));

    await waitFor(() => expect(previewBody).toEqual({ url: PLAYLIST_URL }));
    expect(await within(dialog).findByText('Road Mix')).toBeInTheDocument();
    expect(await within(dialog).findByText(/First Signal/)).toBeInTheDocument();
    expect(await within(dialog).findByText(/Unavailable Signal/)).toBeInTheDocument();
    expect(await within(dialog).findByText(/Broken Entry/)).toBeInTheDocument();

    // Deselect the broken entry (index 2) — only 2 entries selected now.
    const checkboxes = within(dialog).getAllByRole('checkbox');
    await user.click(checkboxes[2]!);
    expect(within(dialog).getByText('2 of 3 selected')).toBeInTheDocument();

    await user.type(
      within(dialog).getByLabelText('Playlist name (optional)'),
      'Road Mix',
    );
    await user.selectOptions(
      within(dialog).getByLabelText('Quality preset'),
      'opus_96',
    );
    await user.click(
      within(dialog).getByRole('button', { name: 'Import selected (2)' }),
    );

    await waitFor(() => expect(sseOpened).toBe(true));
    expect(importBody).toEqual({
      url: PLAYLIST_URL,
      preset: 'opus_96',
      name: 'Road Mix',
      entryIndices: [0, 1],
    });
    expect(await within(dialog).findByText('Queued')).toBeInTheDocument();

    await act(async () => {
      sse.send('downloading', {
        jobId: 'job-pl',
        stage: 'listing',
        progress: 100,
        message: 'Found 2 playlist entries',
      });
    });
    expect(await within(dialog).findByText('Listing playlist entries')).toBeInTheDocument();

    await act(async () => {
      sse.send('downloading', {
        jobId: 'job-pl',
        stage: 'importing',
        progress: 50,
        message: 'Importing 1 of 2: First Signal',
      });
    });
    expect(await within(dialog).findByText('Importing playlist tracks')).toBeInTheDocument();
    expect(within(dialog).getByText('50%')).toBeInTheDocument();

    importFinished = true;
    await act(async () => {
      sse.send('completed', {
        jobId: 'job-pl',
        stage: 'completed',
        progress: 100,
      });
    });

    expect(
      await within(dialog).findByText(
        '1 imported · 1 failed · 1 skipped · 3 total',
      ),
    ).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'Road Mix' })).toBeInTheDocument();
    const entries = await within(dialog).findByRole('list', {
      name: 'Playlist import entries',
    });
    const rows = within(entries).getAllByRole('listitem');
    expect(rows).toHaveLength(3);
    expect(within(rows[0]!).getByText(/First Signal/)).toBeInTheDocument();
    expect(within(rows[1]!).getByText(/Unavailable Signal/)).toBeInTheDocument();
    expect(within(rows[1]!).getByText(/failed — Video unavailable/)).toBeInTheDocument();
    expect(within(rows[2]!).getByText(/Broken Entry/)).toBeInTheDocument();
    expect(within(rows[2]!).getByText(/skipped — Unsupported or missing entry URL/)).toBeInTheDocument();

    const notifications = screen.getByLabelText('Notifications');
    expect(within(notifications).getByText('Playlist import complete')).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Done' }));
    expect(screen.queryByRole('dialog', { name: 'Import playlist' })).not.toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Road Mix' })).toBeInTheDocument();
  });

  it('shows a failed playlist job and lets the user try again', async () => {
    const user = userEvent.setup();
    const sse = createSseStream();
    let sseOpened = false;

    const fetchMock = vi.fn(async (input: string, init?: RequestInit): Promise<Response> => {
      const method = init?.method ?? 'GET';
      if (input === '/api/v1/auth/me') return jsonResponse({ email: EMAIL });
      if (input === '/api/v1/playlists' && method === 'GET') {
        return jsonResponse({ items: [] });
      }
      if (input === '/api/v1/playlists/import/preview' && method === 'POST') {
        return jsonResponse(previewEntries);
      }
      if (input === '/api/v1/playlists/import' && method === 'POST') {
        return jsonResponse({ jobId: 'job-pl-fail' }, 202);
      }
      if (input === '/api/v1/jobs/job-pl-fail/events') {
        sseOpened = true;
        return sse.response;
      }
      throw new Error(`Unexpected request: ${method} ${input}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    renderWithProviders(<AppRoutes />, { route: '/playlists' });
    await screen.findByRole('heading', { name: 'No playlists yet' });
    await user.click(screen.getByRole('button', { name: 'Import playlist' }));
    const dialog = screen.getByRole('dialog', { name: 'Import playlist' });
    await user.type(within(dialog).getByLabelText('Playlist URL'), PLAYLIST_URL);
    await user.click(within(dialog).getByRole('button', { name: 'Preview entries' }));

    await waitFor(() => expect(screen.getByText(/First Signal/)).toBeInTheDocument());
    await user.click(
      within(dialog).getByRole('button', { name: 'Import selected (3)' }),
    );

    await waitFor(() => expect(sseOpened).toBe(true));

    await act(async () => {
      sse.send('failed', {
        jobId: 'job-pl-fail',
        stage: 'failed',
        progress: 0,
        error: { code: 'YT_DLP_FAILED', message: 'Playlist listing failed: private playlist' },
      });
    });

    expect(
      await within(dialog).findByText(
        'Playlist import failed: Playlist listing failed: private playlist',
      ),
    ).toBeInTheDocument();
    const notifications = screen.getByLabelText('Notifications');
    expect(within(notifications).getByText('Playlist import failed')).toBeInTheDocument();

    await user.click(within(dialog).getByRole('button', { name: 'Try again' }));
    expect(within(dialog).getByRole('button', { name: 'Preview entries' })).toBeEnabled();
    expect(within(dialog).queryByText(/Playlist import failed/)).not.toBeInTheDocument();
  });
});
