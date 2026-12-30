import type { PlaylistDoc } from '../../models/Playlist.js';

export interface PlaylistDTO {
  id: string;
  name: string;
  description: string;
  trackIds: string[];
  trackCount: number;
  createdAt: string;
  updatedAt: string;
}

export function toPlaylistDTO(playlist: PlaylistDoc): PlaylistDTO {
  const trackIds = playlist.trackIds.map((id) => id.toString());
  return {
    id: playlist._id.toString(),
    name: playlist.name,
    description: playlist.description,
    trackIds,
    trackCount: trackIds.length,
    createdAt: playlist.createdAt.toISOString(),
    updatedAt: playlist.updatedAt.toISOString(),
  };
}
