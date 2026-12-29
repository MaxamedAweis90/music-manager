import { screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../src/App';
import { errorResponse, jsonResponse, renderWithProviders } from './testUtils';

const EMAIL = 'owner@example.com';

describe('app shell', () => {
  it('shows navigation, account email, player placeholder, and signs out', async () => {
    const user = userEvent.setup();
    let signedOut = false;

    const fetchMock = vi.fn(async (input: string, init?: RequestInit): Promise<Response> => {
      const method = init?.method ?? 'GET';
      if (input === '/api/v1/auth/me') {
        return signedOut
          ? errorResponse(401, 'UNAUTHENTICATED', 'Authentication required')
          : jsonResponse({ email: EMAIL });
      }
      if (input === '/api/v1/auth/logout' && method === 'POST') {
        signedOut = true;
        return jsonResponse({ success: true });
      }
      throw new Error(`Unexpected request: ${method} ${input}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    renderWithProviders(<AppRoutes />, { route: '/library' });

    expect(await screen.findByRole('heading', { name: 'Library' })).toBeInTheDocument();
    expect(screen.getAllByText('UgaasWave').length).toBeGreaterThan(0);

    const nav = screen.getByRole('navigation', { name: 'Main' });
    const links: Array<[string, string]> = [
      ['Library', '/library'],
      ['Import', '/import'],
      ['Playlists', '/playlists'],
      ['Settings', '/settings'],
    ];
    for (const [label, href] of links) {
      expect(within(nav).getByRole('link', { name: label })).toHaveAttribute('href', href);
    }
    expect(within(nav).getByRole('link', { name: 'Library' })).toHaveAttribute(
      'aria-current',
      'page',
    );

    expect(screen.getByText(EMAIL)).toBeInTheDocument();

    const player = screen.getByRole('contentinfo', { name: 'Player' });
    expect(within(player).getByText('Nothing playing')).toBeInTheDocument();
    expect(
      within(player).getByRole('button', { name: 'Play (not available yet)' }),
    ).toBeDisabled();

    await user.click(screen.getByRole('button', { name: 'Sign out' }));

    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.getByText('You have been signed out.')).toBeInTheDocument(),
    );
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/auth/logout',
      expect.objectContaining({ method: 'POST', credentials: 'include' }),
    );
  });

  it('redirects to sign in when there is no session', async () => {
    const fetchMock = vi.fn(async (input: string): Promise<Response> => {
      if (input === '/api/v1/auth/me') {
        return errorResponse(401, 'UNAUTHENTICATED', 'Authentication required');
      }
      throw new Error(`Unexpected request: ${input}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    renderWithProviders(<AppRoutes />, { route: '/settings' });

    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      '/api/v1/auth/me',
      expect.objectContaining({ credentials: 'include' }),
    );
  });
});
