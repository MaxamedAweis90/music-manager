import { screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import type { DeviceDTO, SessionsOverview } from '../src/api/auth';
import { DevicesPanel } from '../src/components/settings/DevicesPanel';
import { jsonResponse, parseBody, renderWithProviders } from './testUtils';

const now = Date.now();
const minutesAgo = (minutes: number) => new Date(now - minutes * 60_000).toISOString();
const inDays = (days: number) => new Date(now + days * 86_400_000).toISOString();

function makeOverview(): SessionsOverview {
  return {
    devices: [
      {
        id: 'd1',
        name: 'Studio laptop',
        saved: true,
        isMain: true,
        ip: '192.168.1.20',
        userAgent: 'Mozilla/5.0 (X11; Linux x86_64) Firefox/142.0',
        createdAt: minutesAgo(600),
        lastSeenAt: minutesAgo(2),
        expiresAt: inDays(80),
        current: true,
      },
      {
        id: 'd2',
        name: 'Kitchen tablet',
        saved: true,
        isMain: false,
        ip: '192.168.1.44',
        userAgent: 'Mozilla/5.0 (Linux; Android 15) Chrome/141.0',
        createdAt: minutesAgo(300),
        lastSeenAt: minutesAgo(45),
        expiresAt: inDays(70),
        current: false,
      },
    ],
    sessions: [
      {
        id: 's1',
        deviceId: 'd1',
        deviceName: 'Studio laptop',
        saved: true,
        ip: '192.168.1.20',
        userAgent: 'Firefox/142.0',
        createdAt: minutesAgo(120),
        lastSeenAt: minutesAgo(1),
        expiresAt: inDays(28),
        current: true,
      },
      {
        id: 's2',
        deviceId: 'd2',
        deviceName: 'Kitchen tablet',
        saved: true,
        ip: '192.168.1.44',
        userAgent: 'Chrome/141.0',
        createdAt: minutesAgo(90),
        lastSeenAt: minutesAgo(45),
        expiresAt: inDays(28),
        current: false,
      },
      {
        id: 's3',
        deviceId: null,
        deviceName: 'Safari on iPhone',
        saved: false,
        ip: '10.0.0.5',
        userAgent: 'Mozilla/5.0 (iPhone) Safari/605.1.15',
        createdAt: minutesAgo(15),
        lastSeenAt: minutesAgo(12),
        expiresAt: inDays(0.4),
        current: false,
      },
    ],
  };
}

interface RecordedCall {
  method: string;
  url: string;
  body?: unknown;
}

function createMockServer() {
  let overview = makeOverview();
  const calls: RecordedCall[] = [];

  const fetchMock = vi.fn(async (input: string, init?: RequestInit): Promise<Response> => {
    const url = input;
    const method = init?.method ?? 'GET';
    const body = init?.body ? parseBody<Record<string, unknown>>(init) : undefined;
    calls.push({ method, url, body });
    expect(init?.credentials).toBe('include');

    if (url === '/api/v1/auth/sessions' && method === 'GET') {
      return jsonResponse(overview);
    }

    if (url === '/api/v1/auth/sessions' && method === 'DELETE') {
      const revoked = overview.sessions.filter((session) => !session.current).length;
      overview = {
        ...overview,
        sessions: overview.sessions.filter((session) => session.current),
      };
      return jsonResponse({ revoked });
    }

    const sessionMatch = url.match(/^\/api\/v1\/auth\/sessions\/([^/]+)$/);
    if (sessionMatch && method === 'DELETE') {
      const id = sessionMatch[1];
      overview = {
        ...overview,
        sessions: overview.sessions.filter((session) => session.id !== id),
      };
      return jsonResponse({ success: true, loggedOut: false });
    }

    const deviceMatch = url.match(/^\/api\/v1\/auth\/devices\/([^/]+)$/);
    if (deviceMatch && method === 'PATCH') {
      const id = deviceMatch[1];
      let updated: DeviceDTO | undefined;
      const devices = overview.devices.map((device) => {
        if (device.id !== id) {
          return body?.isMain === true ? { ...device, isMain: false } : device;
        }
        updated = {
          ...device,
          ...(typeof body?.name === 'string' ? { name: body.name } : {}),
          ...(body?.isMain === true ? { isMain: true } : {}),
        };
        return updated;
      });
      if (!updated) return jsonResponse({ error: { code: 'DEVICE_NOT_FOUND', message: 'Not found' } }, 404);
      overview = {
        ...overview,
        devices,
        sessions: overview.sessions.map((session) =>
          session.deviceId === id && typeof body?.name === 'string'
            ? { ...session, deviceName: body.name }
            : session,
        ),
      };
      return jsonResponse({ device: updated });
    }

    if (deviceMatch && method === 'DELETE') {
      const id = deviceMatch[1];
      const before = overview.sessions.length;
      overview = {
        devices: overview.devices.filter((device) => device.id !== id),
        sessions: overview.sessions.filter((session) => session.deviceId !== id),
      };
      return jsonResponse({
        success: true,
        revokedSessions: before - overview.sessions.length,
        loggedOut: false,
      });
    }

    throw new Error(`Unexpected request: ${method} ${url}`);
  });

  return { fetchMock, calls };
}

describe('devices and sessions list', () => {
  it('renders devices and sessions with main, saved, and current markers', async () => {
    const { fetchMock } = createMockServer();
    vi.stubGlobal('fetch', fetchMock);

    renderWithProviders(<DevicesPanel />);

    expect((await screen.findAllByText('Studio laptop')).length).toBeGreaterThanOrEqual(1);
    expect(screen.getAllByText('Kitchen tablet').length).toBeGreaterThanOrEqual(1);
    expect(screen.getByText('Safari on iPhone')).toBeInTheDocument();
    expect(screen.getByText('Main device')).toBeInTheDocument();
    expect(screen.getAllByText('This device').length).toBeGreaterThanOrEqual(2);
    expect(screen.getAllByText('Saved').length).toBeGreaterThanOrEqual(3);
    expect(screen.getByText('One-time session')).toBeInTheDocument();
    expect(screen.getAllByText('192.168.1.44').length).toBeGreaterThanOrEqual(2);

    expect(
      screen.getByRole('button', { name: 'Set Kitchen tablet as main device' }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Set Studio laptop as main device' }),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: 'Revoke session on Studio laptop' }),
    ).not.toBeInTheDocument();
  });

  it('renames a device and selects a new main device', async () => {
    const user = userEvent.setup();
    const { fetchMock, calls } = createMockServer();
    vi.stubGlobal('fetch', fetchMock);

    renderWithProviders(<DevicesPanel />);
    await screen.findAllByText('Kitchen tablet');

    await user.click(screen.getByRole('button', { name: 'Rename Kitchen tablet' }));
    const nameInput = screen.getByLabelText('Name for Kitchen tablet');
    expect(nameInput).toHaveValue('Kitchen tablet');
    await user.clear(nameInput);
    await user.type(nameInput, 'Studio tablet');
    await user.click(screen.getByRole('button', { name: 'Save name' }));

    expect((await screen.findAllByText('Studio tablet')).length).toBeGreaterThanOrEqual(1);
    await waitFor(() =>
      expect(screen.queryByText('Kitchen tablet')).not.toBeInTheDocument(),
    );
    expect(calls).toContainEqual({
      method: 'PATCH',
      url: '/api/v1/auth/devices/d2',
      body: { name: 'Studio tablet' },
    });

    await user.click(screen.getByRole('button', { name: 'Set Studio tablet as main device' }));

    expect(await screen.findByText('Studio tablet is now the main device.')).toBeInTheDocument();
    expect(
      await screen.findByRole('button', { name: 'Set Studio laptop as main device' }),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(
        screen.queryByRole('button', { name: 'Set Studio tablet as main device' }),
      ).not.toBeInTheDocument(),
    );
    expect(calls).toContainEqual({
      method: 'PATCH',
      url: '/api/v1/auth/devices/d2',
      body: { isMain: true },
    });
  });

  it('forgets a device only after confirmation', async () => {
    const user = userEvent.setup();
    const { fetchMock, calls } = createMockServer();
    vi.stubGlobal('fetch', fetchMock);

    renderWithProviders(<DevicesPanel />);
    await screen.findAllByText('Kitchen tablet');

    await user.click(screen.getByRole('button', { name: 'Forget Kitchen tablet' }));
    await user.click(screen.getByRole('button', { name: 'Cancel forgetting Kitchen tablet' }));
    expect(calls.some((call) => call.method === 'DELETE')).toBe(false);

    await user.click(screen.getByRole('button', { name: 'Forget Kitchen tablet' }));
    await user.click(screen.getByRole('button', { name: 'Confirm forgetting Kitchen tablet' }));

    expect(
      await screen.findByText('Forgot Kitchen tablet and signed out its sessions.'),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.queryByText('Kitchen tablet')).not.toBeInTheDocument(),
    );
    expect(calls).toContainEqual({
      method: 'DELETE',
      url: '/api/v1/auth/devices/d2',
      body: undefined,
    });
  });

  it('revokes a single session and signs out all other sessions', async () => {
    const user = userEvent.setup();
    const { fetchMock, calls } = createMockServer();
    vi.stubGlobal('fetch', fetchMock);

    renderWithProviders(<DevicesPanel />);
    await screen.findByText('Safari on iPhone');
    expect(
      screen.getByRole('button', { name: 'Revoke session on Kitchen tablet' }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: 'Revoke session on Safari on iPhone' }));
    await user.click(
      screen.getByRole('button', { name: 'Confirm revoking session on Safari on iPhone' }),
    );

    expect(
      await screen.findByText('Revoked the session on Safari on iPhone.'),
    ).toBeInTheDocument();
    await waitFor(() =>
      expect(screen.queryByText('Safari on iPhone')).not.toBeInTheDocument(),
    );
    expect(calls).toContainEqual({
      method: 'DELETE',
      url: '/api/v1/auth/sessions/s3',
      body: undefined,
    });

    await user.click(screen.getByRole('button', { name: 'Sign out other sessions' }));
    await user.click(screen.getByRole('button', { name: 'Sign out others' }));

    expect(await screen.findByText('Signed out 1 other session.')).toBeInTheDocument();
    await waitFor(() =>
      expect(
        screen.queryByRole('button', { name: 'Revoke session on Kitchen tablet' }),
      ).not.toBeInTheDocument(),
    );
    expect(calls).toContainEqual({
      method: 'DELETE',
      url: '/api/v1/auth/sessions',
      body: undefined,
    });
  });
});
