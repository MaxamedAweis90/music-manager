import { expect, test, type Page, type Route } from '@playwright/test';
import { CREATED_AT, EMAIL, emptyPlayerSessionRoute, json } from './helpers';

const PASSWORD = 'correct-horse-battery-staple';

interface SessionRecord {
  id: string;
  deviceId: string | null;
  deviceName: string;
  saved: boolean;
  ip: string;
  userAgent: string;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: string;
  current: boolean;
}

interface DeviceRecord {
  id: string;
  name: string;
  saved: boolean;
  isMain: boolean;
  ip: string;
  userAgent: string;
  createdAt: string;
  lastSeenAt: string;
  expiresAt: string;
  current: boolean;
}

interface MockOptions {
  loginStatus?: 'verification_required' | 'authenticated';
  verifyError?: { status: number; code: string; message: string };
}

async function mockApi(page: Page, options: MockOptions = {}) {
  let authenticated = false;
  let verifyBody: Record<string, unknown> | null = null;
  let loginCount = 0;
  let verifyCount = 0;
  const revokedSessions: string[] = [];

  const devices: DeviceRecord[] = [
    {
      id: 'device-1',
      name: 'Owner Laptop',
      saved: true,
      isMain: true,
      ip: '127.0.0.1',
      userAgent: 'Chrome on Linux',
      createdAt: CREATED_AT,
      lastSeenAt: CREATED_AT,
      expiresAt: '2027-03-29T12:00:00.000Z',
      current: true,
    },
  ];
  const sessions: SessionRecord[] = [
    {
      id: 'session-1',
      deviceId: 'device-1',
      deviceName: 'Owner Laptop',
      saved: true,
      ip: '127.0.0.1',
      userAgent: 'Chrome on Linux',
      createdAt: CREATED_AT,
      lastSeenAt: CREATED_AT,
      expiresAt: '2027-03-29T12:00:00.000Z',
      current: true,
    },
    {
      id: 'session-2',
      deviceId: null,
      deviceName: 'Firefox · Linux',
      saved: false,
      ip: '127.0.0.1',
      userAgent: 'Firefox on Linux',
      createdAt: CREATED_AT,
      lastSeenAt: CREATED_AT,
      expiresAt: '2026-12-29T20:00:00.000Z',
      current: false,
    },
  ];

  await page.route('**/api/v1/**', async (route: Route) => {
    const request = route.request();
    const url = new URL(request.url());
    const path = url.pathname;
    const method = request.method();

    if (path === '/api/v1/auth/me' && method === 'GET') {
      if (!authenticated) {
        await json(
          route,
          { error: { code: 'UNAUTHENTICATED', message: 'Authentication required' } },
          401,
        );
        return;
      }
      await json(route, { email: EMAIL });
      return;
    }

    if (path === '/api/v1/auth/login' && method === 'POST') {
      loginCount += 1;
      const loginStatus = options.loginStatus ?? 'verification_required';
      if (loginStatus === 'authenticated') authenticated = true;
      await json(route, {
        status: loginStatus,
        ...(loginStatus === 'authenticated' ? {} : { challengeId: 'challenge-1' }),
      });
      return;
    }

    if (path === '/api/v1/auth/verify' && method === 'POST') {
      verifyCount += 1;
      verifyBody = request.postDataJSON() as Record<string, unknown>;
      if (options.verifyError) {
        await json(
          route,
          {
            error: {
              code: options.verifyError.code,
              message: options.verifyError.message,
            },
          },
          options.verifyError.status,
        );
        return;
      }
      authenticated = true;
      await json(route, { status: 'authenticated' });
      return;
    }

    if (path === '/api/v1/auth/sessions' && method === 'GET') {
      await json(route, { sessions, devices });
      return;
    }

    if (path === '/api/v1/auth/sessions' && method === 'DELETE') {
      const removed = sessions.filter((session) => !session.current).length;
      for (let index = sessions.length - 1; index >= 0; index -= 1) {
        if (!sessions[index]!.current) sessions.splice(index, 1);
      }
      await json(route, { revoked: removed });
      return;
    }

    const sessionMatch = /^\/api\/v1\/auth\/sessions\/([^/]+)$/.exec(path);
    if (sessionMatch && method === 'DELETE') {
      const id = decodeURIComponent(sessionMatch[1]!);
      const index = sessions.findIndex((session) => session.id === id);
      if (index < 0) {
        await json(
          route,
          { error: { code: 'SESSION_NOT_FOUND', message: 'Session not found' } },
          404,
        );
        return;
      }
      const [removed] = sessions.splice(index, 1)!;
      revokedSessions.push(id);
      await json(route, {
        success: true,
        loggedOut: Boolean(removed?.current),
      });
      return;
    }

    if (path === '/api/v1/tracks' && method === 'GET') {
      await json(route, { items: [], nextCursor: null });
      return;
    }

    if (path === '/api/v1/categories' && method === 'GET') {
      await json(route, { items: [] });
      return;
    }

    if (path === '/api/v1/player/session') {
      await emptyPlayerSessionRoute(route, method);
      return;
    }

    await json(
      route,
      { error: { code: 'NOT_FOUND', message: `Unmocked route: ${method} ${path}` } },
      404,
    );
  });

  return {
    getVerifyBody: () => verifyBody,
    getLoginCount: () => loginCount,
    getVerifyCount: () => verifyCount,
    getRevokedSessions: () => revokedSessions,
  };
}

test('signs in with OTP, saves the device, and revokes another session from Settings', async ({
  page,
}) => {
  const api = await mockApi(page);

  await page.goto('/library');
  await expect(page).toHaveURL(/\/login$/);
  await page.getByLabel('Email address').fill(EMAIL);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Continue' }).click();

  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
  await page.getByLabel('Verification code').fill('123456');
  await page.getByLabel('Save this device').check();
  await page.getByRole('button', { name: 'Verify and sign in' }).click();

  await expect(page.getByRole('heading', { name: 'Library', level: 1 })).toBeVisible();
  expect(api.getVerifyBody()).toEqual({
    challengeId: 'challenge-1',
    code: '123456',
    saveDevice: true,
  });

  await page.getByRole('link', { name: 'Settings' }).click();
  await expect(page.getByRole('heading', { name: 'Settings', level: 1 })).toBeVisible();
  await page.getByRole('tab', { name: 'Sessions' }).click();

  await expect(page.getByRole('heading', { name: 'Saved devices' })).toBeVisible();
  await expect(page.getByText('Owner Laptop').first()).toBeVisible();
  await expect(page.getByText('Main device')).toBeVisible();
  await expect(page.getByText('Firefox · Linux')).toBeVisible();

  await page
    .getByRole('button', { name: 'Revoke session on Firefox · Linux' })
    .click();
  await page
    .getByRole('button', { name: 'Confirm revoking session on Firefox · Linux' })
    .click();

  await expect(page.getByText('Revoked the session on Firefox · Linux.')).toBeVisible();
  // The session was revoked - verify the mock API state was updated
  expect(api.getRevokedSessions()).toEqual(['session-2']);
  // Verify the saved device still exists in the saved devices section
  await expect(page.getByText('Saved devices')).toBeVisible();
  await expect(page.getByText('Owner Laptop').first()).toBeVisible();
});

test('shows the device limit error when a new device cannot be added', async ({ page }) => {
  const api = await mockApi(page, {
    verifyError: {
      status: 403,
      code: 'DEVICE_LIMIT_REACHED',
      message: 'Maximum of 5 active devices reached. Revoke a device in Settings first.',
    },
  });

  await page.goto('/login');
  await page.getByLabel('Email address').fill(EMAIL);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Continue' }).click();
  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();

  await page.getByLabel('Verification code').fill('654321');
  await page.getByRole('button', { name: 'Verify and sign in' }).click();

  await expect(
    page.getByRole('alert').filter({
      hasText:
        'Maximum of 5 active devices reached. Revoke a device in Settings first.',
    }),
  ).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Check your email' })).toBeVisible();
  expect(api.getVerifyCount()).toBe(1);
});

test('a saved device signs in without the OTP step', async ({ page }) => {
  await mockApi(page, { loginStatus: 'authenticated' });

  await page.goto('/login');
  await page.getByLabel('Email address').fill(EMAIL);
  await page.getByLabel('Password').fill(PASSWORD);
  await page.getByRole('button', { name: 'Continue' }).click();

  await expect(page.getByRole('heading', { name: 'Library', level: 1 })).toBeVisible();
  await expect(page.getByRole('heading', { name: 'Check your email' })).toHaveCount(0);
});
