import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../src/App';
import { errorResponse, jsonResponse, parseBody, createSseStream, renderWithProviders } from './testUtils';

const EMAIL = 'owner@example.com';
const VIDEO_URL = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';

const searchResult = {
  entries: [
    {
      id: 'dQw4w9WgXcQ',
      title: 'Never Gonna Give You Up',
      channel: 'Rick Astley',
      channelId: 'UCuAXFkgsw1L7xaCfnd5JJOw',
      duration: 213,
      thumbnail: 'https://i.ytimg.com/vi/dQw4w9WgXcQ/hqdefault.jpg',
      url: VIDEO_URL,
    },
  ],
};

describe('import page', () => {
  it('searches, selects a result with quality, submits import, streams progress, and links to the new track', async () => {
    const user = userEvent.setup();
    const sse = createSseStream();
    let sseOpened = false;
    let importCount = 0;

    const fetchMock = vi.fn(async (input: string, init?: RequestInit): Promise<Response> => {
      const method = init?.method ?? 'GET';
      if (input === '/api/v1/auth/me') return jsonResponse({ email: EMAIL });
      if (input.startsWith('/api/v1/tracks/search') && method === 'GET') {
        return jsonResponse(searchResult);
      }
      if (input === '/api/v1/tracks/import' && method === 'POST') {
        importCount += 1;
        expect(parseBody(init)).toEqual({ url: VIDEO_URL, preset: 'opus_96' });
        return jsonResponse({ jobId: 'job-1' }, 202);
      }
      if (input === '/api/v1/jobs/job-1/events') {
        sseOpened = true;
        return sse.response;
      }
      throw new Error(`Unexpected request: ${method} ${input}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    renderWithProviders(<AppRoutes />, { route: '/import' });

    expect(await screen.findByRole('heading', { name: 'Import' })).toBeInTheDocument();

    // Search for a track - set value directly to avoid debounce issues in tests
    const searchInput = screen.getByLabelText('Search YouTube');
    await userEvent.type(searchInput, 'never gonna', { delay: 0 }); // at least 2 chars
    await waitFor(() => expect(screen.getByText('Never Gonna Give You Up')).toBeInTheDocument(), { timeout: 10000 });
    expect(screen.getByText('Rick Astley')).toBeInTheDocument();

    // Expand download options for the first result
    const downloadButton = screen.getByRole('button', { name: /download/i });
    await user.click(downloadButton);

    // Select Opus 96 kbps
    await user.click(screen.getByRole('button', { name: /Opus 96 kbps/ }));

    // Choosing quality collapses the options panel and shows a downloading state.
    expect(
      screen.queryByRole('region', { name: /Download options for Never Gonna Give You Up/ }),
    ).not.toBeInTheDocument();
    await waitFor(() => expect(importCount).toBe(1));
    await waitFor(() => expect(sseOpened).toBe(true));

    expect(
      await screen.findByRole('progressbar', {
        name: 'Import progress for Never Gonna Give You Up',
      }),
    ).toHaveAttribute('aria-valuenow', '0');
    expect(screen.getByText('0%')).toBeInTheDocument();
    const queuedButton = await screen.findByRole('button', {
      name: /Queued Never Gonna Give You Up/,
    });
    expect(queuedButton).toBeDisabled();
    expect(queuedButton.querySelector('svg.uw-spin')).toBeInTheDocument();

    await act(async () => {
      sse.send('queued', { jobId: 'job-1', stage: 'queued', progress: 0 });
      sse.send('downloading', {
        jobId: 'job-1',
        stage: 'downloading',
        progress: 42,
        message: 'Fetching video metadata',
      });
    });
    expect(await screen.findByText('42%')).toBeInTheDocument();
    expect(
      screen.getByRole('progressbar', { name: 'Import progress for Never Gonna Give You Up' }),
    ).toHaveAttribute('aria-valuenow', '42');
    expect(screen.getByText('Downloading', { selector: 'li' })).toHaveAttribute(
      'aria-current',
      'step',
    );
    expect(screen.getByText('Fetching video metadata')).toBeInTheDocument();

    await act(async () => {
      sse.send('transcoding', {
        jobId: 'job-1',
        stage: 'transcoding',
        progress: 78,
        message: 'Transcoding audio',
      });
    });
    expect(await screen.findByText('78%')).toBeInTheDocument();
    expect(screen.getByText('Transcoding', { selector: 'li' })).toHaveAttribute(
      'aria-current',
      'step',
    );

    await act(async () => {
      sse.send('completed', {
        jobId: 'job-1',
        stage: 'completed',
        progress: 100,
        trackId: 'track-42',
      });
    });

    const link = await screen.findByRole('link', { name: 'Open new track in library' });
    expect(link).toHaveAttribute('href', '/library?track=track-42');
    expect(
      screen.getByRole('progressbar', { name: 'Import progress for Never Gonna Give You Up' }),
    ).toHaveAttribute('aria-valuenow', '100');
    expect(
      screen.getByRole('button', { name: 'Downloaded: Never Gonna Give You Up' }),
    ).toBeDisabled();

    const notifications = screen.getByLabelText('Notifications');
    expect(within(notifications).getByText('Import complete')).toBeInTheDocument();
  });

  it('shows library-style track skeletons while search results load', async () => {
    let resolveSearch!: (response: Response) => void;
    const searchResponse = new Promise<Response>((resolve) => {
      resolveSearch = resolve;
    });
    const fetchMock = vi.fn(async (input: string, init?: RequestInit): Promise<Response> => {
      const method = init?.method ?? 'GET';
      if (input === '/api/v1/auth/me') return jsonResponse({ email: EMAIL });
      if (input.startsWith('/api/v1/tracks/search') && method === 'GET') {
        return searchResponse;
      }
      throw new Error(`Unexpected request: ${method} ${input}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    renderWithProviders(<AppRoutes />, { route: '/import' });
    await screen.findByRole('heading', { name: 'Import' });
    await userEvent.type(screen.getByLabelText('Search YouTube'), 'skeleton', { delay: 0 });

    const loading = await screen.findByRole('status', { name: 'Loading search results' });
    expect(loading.querySelectorAll('.uw-skeleton').length).toBeGreaterThan(0);

    resolveSearch(jsonResponse(searchResult));
    expect(await screen.findByText('Never Gonna Give You Up')).toBeInTheDocument();
    expect(
      screen.queryByRole('status', { name: 'Loading search results' }),
    ).not.toBeInTheDocument();
  });

  it('runs multiple downloads at once while keeping the search usable', async () => {
    const user = userEvent.setup();
    const sseOne = createSseStream();
    const sseTwo = createSseStream();
    const opened = new Set<string>();
    const posted: Array<{ url: string; preset: string }> = [];
    const entries = [
      {
        id: 'alpha',
        title: 'Alpha Track',
        channel: 'Channel One',
        channelId: 'UC1',
        duration: 180,
        thumbnail: '',
        url: 'https://www.youtube.com/watch?v=alpha',
        downloadState: 'not_downloaded',
        trackId: null,
      },
      {
        id: 'beta',
        title: 'Beta Track',
        channel: 'Channel Two',
        channelId: 'UC2',
        duration: 200,
        thumbnail: '',
        url: 'https://www.youtube.com/watch?v=beta',
        downloadState: 'not_downloaded',
        trackId: null,
      },
    ];

    const fetchMock = vi.fn(async (input: string, init?: RequestInit): Promise<Response> => {
      const method = init?.method ?? 'GET';
      if (input === '/api/v1/auth/me') return jsonResponse({ email: EMAIL });
      if (input.startsWith('/api/v1/tracks/search') && method === 'GET') {
        return jsonResponse({ entries });
      }
      if (input === '/api/v1/tracks/import' && method === 'POST') {
        const body = parseBody<{ url: string; preset: string }>(init);
        posted.push(body);
        return jsonResponse(
          { jobId: body.url.includes('alpha') ? 'job-alpha' : 'job-beta' },
          202,
        );
      }
      if (input === '/api/v1/jobs/job-alpha/events') {
        opened.add('alpha');
        return sseOne.response;
      }
      if (input === '/api/v1/jobs/job-beta/events') {
        opened.add('beta');
        return sseTwo.response;
      }
      throw new Error(`Unexpected request: ${method} ${input}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    renderWithProviders(<AppRoutes />, { route: '/import' });
    await screen.findByRole('heading', { name: 'Import' });
    const searchInput = screen.getByLabelText('Search YouTube');
    await userEvent.type(searchInput, 'multi', { delay: 0 });
    expect(await screen.findByText('Alpha Track')).toBeInTheDocument();
    expect(screen.getByText('Beta Track')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Download options for Alpha Track' }));
    await user.click(screen.getByRole('button', { name: /Opus 64 kbps/ }));
    await waitFor(() => expect(opened.has('alpha')).toBe(true));
    expect(
      screen.queryByRole('region', { name: 'Download options for Alpha Track' }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: /Queued Alpha Track/ }),
    ).toBeDisabled();

    // Search remains usable and a second download can start while the first runs.
    expect(searchInput).toBeEnabled();
    await user.click(screen.getByRole('button', { name: 'Download options for Beta Track' }));
    await user.click(screen.getByRole('button', { name: /MP3 128 kbps/ }));
    await waitFor(() => expect(opened.has('beta')).toBe(true));
    expect(posted).toEqual([
      { url: 'https://www.youtube.com/watch?v=alpha', preset: 'opus_64' },
      { url: 'https://www.youtube.com/watch?v=beta', preset: 'mp3_128' },
    ]);

    await act(async () => {
      sseOne.send('downloading', { jobId: 'job-alpha', stage: 'downloading', progress: 42 });
      sseTwo.send('downloading', { jobId: 'job-beta', stage: 'downloading', progress: 10 });
    });
    expect(
      await screen.findByRole('button', { name: 'Downloading Alpha Track' }),
    ).toHaveTextContent('Downloading 42%');
    expect(
      screen.getByRole('button', { name: 'Downloading Beta Track' }),
    ).toHaveTextContent('Downloading 10%');

    await act(async () => {
      sseOne.send('completed', {
        jobId: 'job-alpha',
        stage: 'completed',
        progress: 100,
        trackId: 'track-alpha',
      });
    });
    expect(
      await screen.findByRole('button', { name: 'Downloaded: Alpha Track' }),
    ).toBeDisabled();
    expect(
      screen.getByRole('button', { name: 'Downloading Beta Track' }),
    ).toHaveTextContent('Downloading 10%');

    await act(async () => {
      sseTwo.send('completed', {
        jobId: 'job-beta',
        stage: 'completed',
        progress: 100,
        trackId: 'track-beta',
      });
    });
    expect(
      await screen.findByRole('button', { name: 'Downloaded: Beta Track' }),
    ).toBeDisabled();
    expect(screen.getAllByRole('link', { name: 'Open new track in library' })).toHaveLength(2);
  });

  it('shows downloaded results without options and a cloud action for previously deleted tracks', async () => {
    const user = userEvent.setup();
    const posted: Array<{ url: string; preset: string }> = [];
    const fetchMock = vi.fn(async (input: string, init?: RequestInit): Promise<Response> => {
      const method = init?.method ?? 'GET';
      if (input === '/api/v1/auth/me') return jsonResponse({ email: EMAIL });
      if (input.startsWith('/api/v1/tracks/search') && method === 'GET') {
        return jsonResponse({
          entries: [
            {
              id: 'saved',
              title: 'Saved Song',
              channel: 'Library Channel',
              channelId: 'UC1',
              duration: 180,
              thumbnail: '',
              url: 'https://www.youtube.com/watch?v=saved',
              downloadState: 'downloaded',
              trackId: 'track-saved',
            },
            {
              id: 'cloud',
              title: 'Cloud Song',
              channel: 'Deleted Channel',
              channelId: 'UC2',
              duration: 200,
              thumbnail: '',
              url: 'https://www.youtube.com/watch?v=cloud',
              downloadState: 'previously_downloaded',
              trackId: null,
            },
          ],
        });
      }
      if (input === '/api/v1/tracks/import' && method === 'POST') {
        posted.push(parseBody<{ url: string; preset: string }>(init));
        return jsonResponse({ jobId: 'job-cloud' }, 202);
      }
      if (input === '/api/v1/jobs/job-cloud/events') {
        return createSseStream().response;
      }
      throw new Error(`Unexpected request: ${method} ${input}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    renderWithProviders(<AppRoutes />, { route: '/import' });
    await screen.findByRole('heading', { name: 'Import' });
    await userEvent.type(screen.getByLabelText('Search YouTube'), 'songs', { delay: 0 });
    expect(await screen.findByText('Saved Song')).toBeInTheDocument();

    const downloadedButton = screen.getByRole('button', { name: 'Downloaded: Saved Song' });
    expect(downloadedButton).toBeDisabled();
    expect(
      screen.queryByRole('button', { name: 'Download options for Saved Song' }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('region', { name: 'Download options for Saved Song' }),
    ).not.toBeInTheDocument();

    const cloudButton = screen.getByRole('button', { name: 'Download again: Cloud Song' });
    expect(cloudButton).toHaveAttribute('data-download-state', 'previously_downloaded');
    await user.click(cloudButton);
    expect(
      screen.getByRole('region', { name: 'Download options for Cloud Song' }),
    ).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: /MP3 192 kbps/ }));
    await waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]).toEqual({
      url: 'https://www.youtube.com/watch?v=cloud',
      preset: 'mp3_192',
    });
    expect(
      screen.queryByRole('region', { name: 'Download options for Cloud Song' }),
    ).not.toBeInTheDocument();
  });

  it('shows a failed import error, toast, and re-enables the form', async () => {
    const user = userEvent.setup();
    const sse = createSseStream();
    let sseOpened = false;
    let _searchCount = 0;

    const fetchMock = vi.fn(async (input: string, init?: RequestInit): Promise<Response> => {
      const method = init?.method ?? 'GET';
      if (input === '/api/v1/auth/me') return jsonResponse({ email: EMAIL });
      if (input.startsWith('/api/v1/tracks/search') && method === 'GET') {
        _searchCount += 1;
        return jsonResponse(searchResult);
      }
      if (input === '/api/v1/tracks/import' && method === 'POST') {
        return jsonResponse({ jobId: 'job-2' }, 202);
      }
      if (input === '/api/v1/jobs/job-2/events') {
        sseOpened = true;
        return sse.response;
      }
      throw new Error(`Unexpected request: ${method} ${input}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    renderWithProviders(<AppRoutes />, { route: '/import' });
    await screen.findByRole('heading', { name: 'Import' });

    const searchInput = screen.getByLabelText('Search YouTube');
    await userEvent.type(searchInput, 'never gonna', { delay: 0 });
    await waitFor(() => expect(_searchCount).toBeGreaterThanOrEqual(1), { timeout: 10000 });

    await user.click(screen.getByRole('button', { name: /download/i }));
    await user.click(screen.getByRole('button', { name: /MP3 192 kbps/ }));

    await waitFor(() => expect(sseOpened).toBe(true));
    await act(async () => {
      sse.send('failed', {
        jobId: 'job-2',
        stage: 'failed',
        progress: 55,
        error: { code: 'VIDEO_UNAVAILABLE', message: 'That video is unavailable.' },
      });
    });

    expect(await screen.findByText('Import failed: That video is unavailable.')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: 'Open new track in library' })).not.toBeInTheDocument();
    const notifications = screen.getByLabelText('Notifications');
    expect(within(notifications).getByText('Import failed')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Import first result' })).toBeEnabled();
  });

  it('redirects to sign in when the SSE stream returns 401', async () => {
    const user = userEvent.setup();
    let _searchCount = 0;

    const fetchMock = vi.fn(async (input: string, init?: RequestInit): Promise<Response> => {
      const method = init?.method ?? 'GET';
      if (input === '/api/v1/auth/me') return jsonResponse({ email: EMAIL });
      if (input.startsWith('/api/v1/tracks/search') && method === 'GET') {
        _searchCount += 1;
        return jsonResponse(searchResult);
      }
      if (input === '/api/v1/tracks/import' && method === 'POST') {
        return jsonResponse({ jobId: 'job-auth' }, 202);
      }
      if (input === '/api/v1/jobs/job-auth/events') {
        return errorResponse(401, 'UNAUTHENTICATED', 'Authentication required');
      }
      throw new Error(`Unexpected request: ${method} ${input}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    renderWithProviders(<AppRoutes />, { route: '/import' });
    await screen.findByRole('heading', { name: 'Import' });

    const searchInput = screen.getByLabelText('Search YouTube');
    await userEvent.type(searchInput, 'never gonna', { delay: 0 });
    await waitFor(() => expect(_searchCount).toBeGreaterThanOrEqual(1), { timeout: 10000 });

    await user.click(screen.getByRole('button', { name: /download/i }));
    await user.click(screen.getByRole('button', { name: /MP3 192 kbps/ }));

    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
  });

  it('shows no results message for empty search result', async () => {
    const user = userEvent.setup();

    const fetchMock = vi.fn(async (input: string, init?: RequestInit): Promise<Response> => {
      const method = init?.method ?? 'GET';
      if (input === '/api/v1/auth/me') return jsonResponse({ email: EMAIL });
      if (input.startsWith('/api/v1/tracks/search') && method === 'GET') {
        return jsonResponse({ entries: [] });
      }
      throw new Error(`Unexpected request: ${method} ${input}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    renderWithProviders(<AppRoutes />, { route: '/import' });
    await screen.findByRole('heading', { name: 'Import' });

    const searchInput = screen.getByLabelText('Search YouTube');
    await user.type(searchInput, 'nonexistent query that returns nothing');
    await waitFor(() => expect(screen.getByText('No results found. Try a different search.')).toBeInTheDocument(), { timeout: 5000 });
  });

  it('does not search until at least 2 characters are typed', async () => {
    const user = userEvent.setup();

    const fetchMock = vi.fn(async (input: string, init?: RequestInit): Promise<Response> => {
      const method = init?.method ?? 'GET';
      if (input === '/api/v1/auth/me') return jsonResponse({ email: EMAIL });
      if (input.startsWith('/api/v1/tracks/search') && method === 'GET') {
        return jsonResponse(searchResult);
      }
      throw new Error(`Unexpected request: ${method} ${input}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    renderWithProviders(<AppRoutes />, { route: '/import' });
    await screen.findByRole('heading', { name: 'Import' });

    const searchInput = screen.getByLabelText('Search YouTube');
    await user.type(searchInput, 'a');
    await vi.waitFor(() => expect(fetchMock).not.toHaveBeenCalledWith(
      expect.stringContaining('/api/v1/tracks/search'),
      expect.anything()
    ), { timeout: 5000 });
  });
});