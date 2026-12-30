import { act, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../src/App';
import { errorResponse, jsonResponse, parseBody, createSseStream, renderWithProviders } from './testUtils';

const EMAIL = 'owner@example.com';
const VIDEO_URL = 'https://www.youtube.com/watch?v=dQw4w9WgXcQ';

describe('import page', () => {
  it('validates the URL, submits URL + preset, streams progress, and links to the new track', async () => {
    const user = userEvent.setup();
    const sse = createSseStream();
    let sseOpened = false;

    const fetchMock = vi.fn(async (input: string, init?: RequestInit): Promise<Response> => {
      const method = init?.method ?? 'GET';
      if (input === '/api/v1/auth/me') return jsonResponse({ email: EMAIL });
      if (input === '/api/v1/tracks/import' && method === 'POST') {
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

    // Formats are hidden until a valid YouTube URL is pasted.
    const urlInput = screen.getByLabelText('YouTube URL');
    await user.type(urlInput, VIDEO_URL);
    expect(screen.getByRole('radio', { name: /MP3 192 kbps/ })).toBeChecked();
    expect(screen.getByText('High quality with broad device compatibility.')).toBeInTheDocument();
    expect(screen.getByText('Efficient modern codec with strong quality per byte.')).toBeInTheDocument();

    await user.clear(urlInput);
    await user.type(urlInput, 'https://example.com/watch?v=abc');
    await user.click(screen.getByRole('button', { name: 'Import track' }));
    expect(await screen.findByText('Only YouTube links are supported.')).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalledWith(
      '/api/v1/tracks/import',
      expect.objectContaining({ method: 'POST' }),
    );

    await user.clear(urlInput);
    await user.type(urlInput, VIDEO_URL);
    await user.click(screen.getByRole('radio', { name: /Opus 96 kbps/ }));
    expect(screen.getByRole('radio', { name: /Opus 96 kbps/ })).toBeChecked();

    await user.click(screen.getByRole('button', { name: 'Import track' }));

    await waitFor(() => expect(sseOpened).toBe(true));
    expect(await screen.findByRole('progressbar', { name: 'Import progress' })).toHaveAttribute(
      'aria-valuenow',
      '0',
    );
    expect(screen.getByText('0%')).toBeInTheDocument();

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
    expect(screen.getByRole('progressbar', { name: 'Import progress' })).toHaveAttribute(
      'aria-valuenow',
      '42',
    );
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
    expect(screen.getByRole('progressbar', { name: 'Import progress' })).toHaveAttribute(
      'aria-valuenow',
      '100',
    );

    const notifications = screen.getByLabelText('Notifications');
    expect(within(notifications).getByText('Import complete')).toBeInTheDocument();
  });

  it('shows a failed import error, toast, and re-enables the form', async () => {
    const user = userEvent.setup();
    const sse = createSseStream();
    let sseOpened = false;

    const fetchMock = vi.fn(async (input: string, init?: RequestInit): Promise<Response> => {
      const method = init?.method ?? 'GET';
      if (input === '/api/v1/auth/me') return jsonResponse({ email: EMAIL });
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
    await user.type(screen.getByLabelText('YouTube URL'), VIDEO_URL);
    await user.click(screen.getByRole('button', { name: 'Import track' }));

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
    expect(screen.getByRole('button', { name: 'Import track' })).toBeEnabled();
  });

  it('redirects to sign in when the SSE stream returns 401', async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn(async (input: string, init?: RequestInit): Promise<Response> => {
      const method = init?.method ?? 'GET';
      if (input === '/api/v1/auth/me') return jsonResponse({ email: EMAIL });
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
    await user.type(screen.getByLabelText('YouTube URL'), VIDEO_URL);
    await user.click(screen.getByRole('button', { name: 'Import track' }));

    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
  });
});
