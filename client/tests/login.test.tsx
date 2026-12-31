import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { AppRoutes } from '../src/App';
import { errorResponse, jsonResponse, parseBody, renderWithProviders } from './testUtils';

const EMAIL = 'owner@example.com';
const PASSWORD = 'correct-horse-battery-staple';
const CHALLENGE_ID = '0123456789abcdef01234567';

describe('login flow', () => {
  it('signs in with password, verifies the email code, and saves the device', async () => {
    const user = userEvent.setup();
    let authenticated = false;

    const fetchMock = vi.fn(async (input: string, init?: RequestInit): Promise<Response> => {
      const url = input;
      const method = init?.method ?? 'GET';
      expect(init?.credentials).toBe('include');

      if (url === '/api/v1/auth/me') {
        return authenticated
          ? jsonResponse({ email: EMAIL })
          : errorResponse(401, 'UNAUTHENTICATED', 'Authentication required');
      }
      if (url === '/api/v1/auth/login' && method === 'POST') {
        expect(parseBody(init)).toEqual({ email: EMAIL, password: PASSWORD });
        return jsonResponse({ status: 'verification_required', challengeId: CHALLENGE_ID });
      }
      if (url === '/api/v1/auth/verify' && method === 'POST') {
        expect(parseBody(init)).toEqual({
          challengeId: CHALLENGE_ID,
          code: '123456',
          saveDevice: true,
        });
        authenticated = true;
        return jsonResponse({ status: 'authenticated' });
      }
      if (url.startsWith('/api/v1/tracks')) {
        return jsonResponse({ items: [], nextCursor: null });
      }
      if (url === '/api/v1/categories') {
        return jsonResponse({ items: [] });
      }
      if (url === '/api/v1/player/session') {
        return jsonResponse({ session: null });
      }
      throw new Error(`Unexpected request: ${method} ${url}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    renderWithProviders(<AppRoutes />, { route: '/login' });

    await user.type(await screen.findByLabelText('Email address'), EMAIL);
    await user.type(screen.getByLabelText('Password'), PASSWORD);
    await user.click(screen.getByRole('button', { name: 'Continue' }));

    expect(
      await screen.findByRole('heading', { name: 'Check your email' }),
    ).toBeInTheDocument();

    const saveCheckbox = screen.getByRole('checkbox', { name: /save this device/i });
    expect(saveCheckbox).not.toBeChecked();
    await user.click(saveCheckbox);

    const codeInput = screen.getByLabelText('Verification code');
    await user.type(codeInput, '12ab3456');
    expect(codeInput).toHaveValue('123456');

    await user.click(screen.getByRole('button', { name: 'Verify and sign in' }));

    expect(await screen.findByRole('heading', { name: 'Library' })).toBeInTheDocument();
    await waitFor(() => expect(screen.getByText(EMAIL)).toBeInTheDocument());
    expect(fetchMock).toHaveBeenCalledTimes(7);
  });

  it('shows a clear error when the email or password is wrong', async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn(async (input: string, init?: RequestInit): Promise<Response> => {
      const method = init?.method ?? 'GET';
      if (input === '/api/v1/auth/me') {
        return errorResponse(401, 'UNAUTHENTICATED', 'Authentication required');
      }
      if (input === '/api/v1/auth/login' && method === 'POST') {
        return errorResponse(401, 'INVALID_CREDENTIALS', 'Invalid email or password');
      }
      throw new Error(`Unexpected request: ${method} ${input}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    renderWithProviders(<AppRoutes />, { route: '/login' });

    await user.type(await screen.findByLabelText('Email address'), EMAIL);
    await user.type(screen.getByLabelText('Password'), 'not-the-password');
    await user.click(screen.getByRole('button', { name: 'Continue' }));

    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid email or password');
    expect(screen.getByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('surfaces the device limit error on the code step', async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn(async (input: string, init?: RequestInit): Promise<Response> => {
      const method = init?.method ?? 'GET';
      if (input === '/api/v1/auth/me') {
        return errorResponse(401, 'UNAUTHENTICATED', 'Authentication required');
      }
      if (input === '/api/v1/auth/login' && method === 'POST') {
        return jsonResponse({ status: 'verification_required', challengeId: CHALLENGE_ID });
      }
      if (input === '/api/v1/auth/verify' && method === 'POST') {
        return errorResponse(
          403,
          'DEVICE_LIMIT_REACHED',
          'Maximum of 5 active devices reached. Revoke a device in Settings first.',
        );
      }
      throw new Error(`Unexpected request: ${method} ${input}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    renderWithProviders(<AppRoutes />, { route: '/login' });

    await user.type(await screen.findByLabelText('Email address'), EMAIL);
    await user.type(screen.getByLabelText('Password'), PASSWORD);
    await user.click(screen.getByRole('button', { name: 'Continue' }));
    await screen.findByRole('heading', { name: 'Check your email' });

    await user.type(screen.getByLabelText('Verification code'), '654321');
    await user.click(screen.getByRole('button', { name: 'Verify and sign in' }));

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Maximum of 5 active devices reached. Revoke a device in Settings first.',
    );
    expect(screen.getByRole('heading', { name: 'Check your email' })).toBeInTheDocument();
  });

  it('resets a password with the emailed code and returns to sign in', async () => {
    const user = userEvent.setup();
    const newPassword = 'a-brand-new-password';

    const fetchMock = vi.fn(async (input: string, init?: RequestInit): Promise<Response> => {
      const method = init?.method ?? 'GET';
      if (input === '/api/v1/auth/me') {
        return errorResponse(401, 'UNAUTHENTICATED', 'Authentication required');
      }
      if (input === '/api/v1/auth/forgot-password' && method === 'POST') {
        expect(parseBody(init)).toEqual({ email: EMAIL });
        return jsonResponse({ status: 'sent' }, 202);
      }
      if (input === '/api/v1/auth/reset-password' && method === 'POST') {
        expect(parseBody(init)).toEqual({
          email: EMAIL,
          code: '654321',
          newPassword,
        });
        return jsonResponse({ status: 'password_reset' });
      }
      throw new Error(`Unexpected request: ${method} ${input}`);
    });
    vi.stubGlobal('fetch', fetchMock);

    renderWithProviders(<AppRoutes />, { route: '/login' });

    await screen.findByLabelText('Email address');
    await user.click(screen.getByRole('link', { name: 'Forgot password?' }));

    expect(
      await screen.findByRole('heading', { name: 'Reset your password' }),
    ).toBeInTheDocument();

    await user.type(screen.getByLabelText('Email address'), EMAIL);
    await user.click(screen.getByRole('button', { name: 'Send reset code' }));

    expect(await screen.findByText(/a 6-digit reset code is on its way/i)).toBeInTheDocument();

    await user.type(screen.getByLabelText('Reset code'), '654321');
    await user.type(screen.getByLabelText('New password'), newPassword);
    await user.type(screen.getByLabelText('Confirm new password'), newPassword);
    await user.click(screen.getByRole('button', { name: 'Reset password' }));

    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
    expect(
      screen.getByText('Password updated. Sign in with your new password.'),
    ).toBeInTheDocument();
  });
});
