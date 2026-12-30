import { apiRequest } from './http';
import type { TrackDTO } from './tracks';

export interface PlaylistDTO {
  id: string;
  name: string;
  description: string;
  trackIds: string[];
  trackCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface PlaylistListResponse {
  items: PlaylistDTO[];
}

export interface PlaylistResponse {
  playlist: PlaylistDTO;
}

export interface PlaylistDetailResponse {
  playlist: PlaylistDTO;
  tracks: TrackDTO[];
}

export interface CreatePlaylistInput {
  name: string;
  description?: string;
}

export interface UpdatePlaylistInput {
  name?: string;
  description?: string;
}

export const playlistKeys = {
  all: ['playlists'] as const,
  lists: () => ['playlists', 'list'] as const,
  list: () => ['playlists', 'list'] as const,
  detail: (id: string) => ['playlists', 'detail', id] as const,
};

export const playlistsApi = {
  list(signal?: AbortSignal): Promise<PlaylistListResponse> {
    return apiRequest<PlaylistListResponse>('/playlists', { signal });
  },

  get(id: string, signal?: AbortSignal): Promise<PlaylistDetailResponse> {
    return apiRequest<PlaylistDetailResponse>(`/playlists/${encodeURIComponent(id)}`, {
      signal,
    });
  },

  create(input: CreatePlaylistInput): Promise<PlaylistResponse> {
    return apiRequest<PlaylistResponse>('/playlists', {
      method: 'POST',
      body: input,
    });
  },

  update(id: string, input: UpdatePlaylistInput): Promise<PlaylistResponse> {
    return apiRequest<PlaylistResponse>(`/playlists/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: input,
    });
  },

  remove(id: string): Promise<{ success: boolean }> {
    return apiRequest<{ success: boolean }>(`/playlists/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },

  setTracks(id: string, trackIds: string[]): Promise<PlaylistResponse> {
    return apiRequest<PlaylistResponse>(`/playlists/${encodeURIComponent(id)}/tracks`, {
      method: 'PUT',
      body: { trackIds },
    });
  },

  addTrack(id: string, trackId: string): Promise<PlaylistResponse> {
    return apiRequest<PlaylistResponse>(
      `/playlists/${encodeURIComponent(id)}/tracks/${encodeURIComponent(trackId)}`,
      { method: 'POST' },
    );
  },

  removeTrack(id: string, trackId: string): Promise<PlaylistResponse> {
    return apiRequest<PlaylistResponse>(
      `/playlists/${encodeURIComponent(id)}/tracks/${encodeURIComponent(trackId)}`,
      { method: 'DELETE' },
    );
  },
};
