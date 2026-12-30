import { useQuery } from '@tanstack/react-query';
import type { TrackStorageState } from './tracks';
import { apiRequest } from './http';

export interface YtDlpVersionInfo {
  available: boolean;
  version: string | null;
  error: string | null;
  checkedAt: string;
}

export interface StorageUsage {
  local: {
    audioBytes: number;
    coverBytes: number;
    totalBytes: number;
    audioFiles: number;
    coverFiles: number;
  };
  gridfs: {
    audioBytes: number;
    coverBytes: number;
    totalBytes: number;
    audioFiles: number;
    coverFiles: number;
  };
  tracks: {
    total: number;
    byState: Record<TrackStorageState, number>;
  };
}

export interface SettingsStatus {
  ytDlp: YtDlpVersionInfo;
  storage: StorageUsage;
}

export interface YtDlpUpdateResult {
  success: boolean;
  exitCode: number;
  output: string;
  version: string | null;
  available: boolean;
  checkedAt: string;
}

export const settingsKeys = {
  status: ['settings', 'status'] as const,
};

export const settingsApi = {
  status(signal?: AbortSignal): Promise<SettingsStatus> {
    return apiRequest<SettingsStatus>('/settings/status', { signal });
  },

  updateYtDlp(): Promise<YtDlpUpdateResult> {
    return apiRequest<YtDlpUpdateResult>('/settings/yt-dlp/update', {
      method: 'POST',
    });
  },
};

export function useSettingsStatusQuery() {
  return useQuery({
    queryKey: settingsKeys.status,
    queryFn: ({ signal }) => settingsApi.status(signal),
    retry: false,
  });
}
