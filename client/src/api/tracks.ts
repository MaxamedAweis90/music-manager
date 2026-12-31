import { apiRequest, apiUrl } from './http';

export const TRACK_STORAGE_STATES = ['local_only', 'synced', 'db_only'] as const;
export type TrackStorageState = (typeof TRACK_STORAGE_STATES)[number];

export const IMPORT_PRESETS = ['mp3_192', 'mp3_128', 'opus_96', 'opus_64', 'copy'] as const;
export type ImportPreset = (typeof IMPORT_PRESETS)[number];

export const STORAGE_ACTIONS = ['push', 'pull', 'offload'] as const;
export type StorageAction = (typeof STORAGE_ACTIONS)[number];

export const TRACK_SORTS = [
  'createdAt:desc',
  'createdAt:asc',
  'title:asc',
  'title:desc',
  'artist:asc',
  'artist:desc',
] as const;
export type TrackSort = (typeof TRACK_SORTS)[number];

export const TRACK_SORT_INFO: Record<TrackSort, string> = {
  'createdAt:desc': 'Newest first',
  'createdAt:asc': 'Oldest first',
  'title:asc': 'Title A–Z',
  'title:desc': 'Title Z–A',
  'artist:asc': 'Artist A–Z',
  'artist:desc': 'Artist Z–A',
};

export interface TrackDTO {
  id: string;
  title: string;
  artist: string;
  album: string;
  durationSec: number;
  format: string;
  bitrateKbps: number | null;
  sizeBytes: number;
  sha256: string;
  sourceUrl: string;
  sourceId: string;
  preset: string;
  storageState: TrackStorageState;
  categoryIds: string[];
  hasCover: boolean;
  createdAt: string;
  updatedAt: string;
}

export interface TrackListResponse {
  items: TrackDTO[];
  nextCursor: string | null;
}

export interface TrackDetailResponse {
  track: TrackDTO;
}

export interface ListTracksParams {
  cursor?: string;
  limit?: number;
  q?: string;
  storageState?: TrackStorageState;
  categoryId?: string;
  sort?: TrackSort;
}

export interface ImportTrackInput {
  url: string;
  preset: ImportPreset;
}

export const SEARCH_DOWNLOAD_STATES = [
  'not_downloaded',
  'downloaded',
  'previously_downloaded',
] as const;
export type SearchDownloadState = (typeof SEARCH_DOWNLOAD_STATES)[number];

export interface SearchResultEntry {
  id: string;
  title: string;
  channel: string;
  channelId: string;
  duration: number;
  thumbnail: string;
  url: string;
  downloadState?: SearchDownloadState;
  trackId?: string | null;
}

export interface SearchResult {
  entries: SearchResultEntry[];
}

export interface UpdateTrackInput {
  title?: string;
  artist?: string;
  album?: string;
  categoryIds?: string[];
}

export interface JobAcceptedResponse {
  jobId: string;
}

export const trackKeys = {
  all: ['tracks'] as const,
  lists: () => ['tracks', 'list'] as const,
  list: (params: ListTracksParams) => ['tracks', 'list', params] as const,
  detail: (id: string) => ['tracks', 'detail', id] as const,
};

export const IMPORT_PRESET_INFO: Record<
  ImportPreset,
  { label: string; format: string; description: string }
> = {
  mp3_192: {
    label: 'MP3 192 kbps',
    format: 'MP3',
    description: 'High quality with broad device compatibility.',
  },
  mp3_128: {
    label: 'MP3 128 kbps',
    format: 'MP3',
    description: 'Balanced size and quality for everyday listening.',
  },
  opus_96: {
    label: 'Opus 96 kbps',
    format: 'Opus',
    description: 'Efficient modern codec with strong quality per byte.',
  },
  opus_64: {
    label: 'Opus 64 kbps',
    format: 'Opus',
    description: 'Smallest files for long mixes and space-saving.',
  },
  copy: {
    label: 'Copy stream',
    format: 'Original',
    description: 'Keep the source audio unmodified when the codec is supported.',
  },
};

export const tracksApi = {
  list(params: ListTracksParams, signal?: AbortSignal): Promise<TrackListResponse> {
    const search = new URLSearchParams();
    if (params.cursor) search.set('cursor', params.cursor);
    if (params.limit !== undefined) search.set('limit', String(params.limit));
    if (params.q) search.set('q', params.q);
    if (params.storageState) search.set('storageState', params.storageState);
    if (params.categoryId) search.set('categoryId', params.categoryId);
    if (params.sort) search.set('sort', params.sort);
    const query = search.toString();
    return apiRequest<TrackListResponse>(`/tracks${query ? `?${query}` : ''}`, { signal });
  },

  get(id: string, signal?: AbortSignal): Promise<TrackDetailResponse> {
    return apiRequest<TrackDetailResponse>(`/tracks/${encodeURIComponent(id)}`, { signal });
  },

  importUrl(input: ImportTrackInput): Promise<JobAcceptedResponse> {
    return apiRequest<JobAcceptedResponse>('/tracks/import', {
      method: 'POST',
      body: input,
    });
  },

  update(id: string, input: UpdateTrackInput): Promise<TrackDetailResponse> {
    return apiRequest<TrackDetailResponse>(`/tracks/${encodeURIComponent(id)}`, {
      method: 'PATCH',
      body: input,
    });
  },

  remove(id: string): Promise<{ success: boolean }> {
    return apiRequest<{ success: boolean }>(`/tracks/${encodeURIComponent(id)}`, {
      method: 'DELETE',
    });
  },

  storageAction(id: string, action: StorageAction): Promise<JobAcceptedResponse> {
    return apiRequest<JobAcceptedResponse>(
      `/tracks/${encodeURIComponent(id)}/storage/${action}`,
      { method: 'POST' },
    );
  },

  coverUrl(id: string): string {
    return apiUrl(`/tracks/${encodeURIComponent(id)}/cover`);
  },

  streamUrl(id: string): string {
    return apiUrl(`/tracks/${encodeURIComponent(id)}/stream`);
  },

  search(query: string, signal?: AbortSignal): Promise<SearchResult> {
    const search = new URLSearchParams();
    search.set('q', query);
    return apiRequest<SearchResult>(`/tracks/search?${search.toString()}`, { signal });
  },
};
