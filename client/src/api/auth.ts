import { useQuery } from '@tanstack/react-query';
import { apiRequest } from './http';

export interface MeResponse {
  email: string;
}

export type LoginResponse =
  | { status: 'authenticated' }
  | { status: 'verification_required'; challengeId: string };

export interface SessionDTO {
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

export interface DeviceDTO {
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

export interface SessionsOverview {
  sessions: SessionDTO[];
  devices: DeviceDTO[];
}

export interface RevokeSessionResponse {
  success: boolean;
  loggedOut: boolean;
}

export interface RevokeOthersResponse {
  revoked: number;
}

export interface RevokeDeviceResponse {
  success: boolean;
  revokedSessions: number;
  loggedOut: boolean;
}

export interface UpdateDeviceResponse {
  device: DeviceDTO;
}

export const authKeys = {
  me: ['auth', 'me'] as const,
  sessions: ['auth', 'sessions'] as const,
};

export const authApi = {
  me(signal?: AbortSignal): Promise<MeResponse> {
    return apiRequest<MeResponse>('/auth/me', { signal });
  },

  login(email: string, password: string): Promise<LoginResponse> {
    return apiRequest<LoginResponse>('/auth/login', {
      method: 'POST',
      body: { email, password },
    });
  },

  verify(challengeId: string, code: string, saveDevice: boolean): Promise<{ status: 'authenticated' }> {
    return apiRequest<{ status: 'authenticated' }>('/auth/verify', {
      method: 'POST',
      body: { challengeId, code, saveDevice },
    });
  },

  resend(challengeId: string): Promise<{ status: 'sent' }> {
    return apiRequest<{ status: 'sent' }>('/auth/resend', {
      method: 'POST',
      body: { challengeId },
    });
  },

  forgotPassword(email: string): Promise<{ status: 'sent' }> {
    return apiRequest<{ status: 'sent' }>('/auth/forgot-password', {
      method: 'POST',
      body: { email },
    });
  },

  resetPassword(email: string, code: string, newPassword: string): Promise<{ status: 'password_reset' }> {
    return apiRequest<{ status: 'password_reset' }>('/auth/reset-password', {
      method: 'POST',
      body: { email, code, newPassword },
    });
  },

  logout(): Promise<{ success: boolean }> {
    return apiRequest<{ success: boolean }>('/auth/logout', { method: 'POST' });
  },

  changePassword(currentPassword: string, newPassword: string): Promise<{ success: boolean }> {
    return apiRequest<{ success: boolean }>('/auth/change-password', {
      method: 'POST',
      body: { currentPassword, newPassword },
    });
  },

  sessions(signal?: AbortSignal): Promise<SessionsOverview> {
    return apiRequest<SessionsOverview>('/auth/sessions', { signal });
  },

  revokeSession(id: string): Promise<RevokeSessionResponse> {
    return apiRequest<RevokeSessionResponse>(`/auth/sessions/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },

  revokeOtherSessions(): Promise<RevokeOthersResponse> {
    return apiRequest<RevokeOthersResponse>('/auth/sessions', { method: 'DELETE' });
  },

  updateDevice(id: string, body: { name?: string; isMain?: boolean }): Promise<UpdateDeviceResponse> {
    return apiRequest<UpdateDeviceResponse>(`/auth/devices/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body,
    });
  },

  revokeDevice(id: string): Promise<RevokeDeviceResponse> {
    return apiRequest<RevokeDeviceResponse>(`/auth/devices/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },
};

export function useMeQuery() {
  return useQuery({
    queryKey: authKeys.me,
    queryFn: ({ signal }) => authApi.me(signal),
    retry: false,
  });
}

export function useSessionsQuery() {
  return useQuery({
    queryKey: authKeys.sessions,
    queryFn: ({ signal }) => authApi.sessions(signal),
    retry: false,
  });
}
