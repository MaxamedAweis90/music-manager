import { Types, type HydratedDocument } from 'mongoose';
import { AppError } from '../../errors/AppError.js';
import { PlaylistModel, type PlaylistDoc } from '../../models/Playlist.js';
import { TrackModel } from '../../models/Track.js';
import { toPlaylistDTO, type PlaylistDTO } from './playlistDto.js';
import { toTrackDTO, type TrackDTO } from './trackDto.js';

const PLAYLIST_NOT_FOUND_MESSAGE = 'Playlist not found';

function playlistNotFound(): AppError {
  return new AppError(404, 'PLAYLIST_NOT_FOUND', PLAYLIST_NOT_FOUND_MESSAGE);
}

function toObjectId(value: string): Types.ObjectId {
  return new Types.ObjectId(value);
}

async function findPlaylistOrThrow(
  id: string,
): Promise<HydratedDocument<PlaylistDoc>> {
  const playlist = await PlaylistModel.findById(toObjectId(id)).exec();
  if (!playlist) throw playlistNotFound();
  return playlist;
}

/**
 * Verifies that every referenced track exists before linking it to a playlist.
 * Unknown ids are rejected as a batch so clients can surface the bad references.
 */
async function assertTracksExist(trackIds: string[]): Promise<void> {
  if (trackIds.length === 0) return;
  const objectIds = trackIds.map(toObjectId);
  const found = await TrackModel.find({ _id: { $in: objectIds } })
    .select({ _id: 1 })
    .lean()
    .exec();
  const foundIds = new Set(found.map((track) => track._id.toString()));
  const missing = trackIds.filter((id) => !foundIds.has(id));
  if (missing.length > 0) {
    throw new AppError(
      400,
      'UNKNOWN_TRACK_IDS',
      'One or more tracks do not exist',
      { trackIds: missing },
    );
  }
}

export interface CreatePlaylistInput {
  name: string;
  description?: string;
}

export interface UpdatePlaylistInput {
  name?: string;
  description?: string;
}

export interface PlaylistDetail {
  playlist: PlaylistDTO;
  tracks: TrackDTO[];
}

export async function listPlaylists(): Promise<PlaylistDTO[]> {
  const playlists = await PlaylistModel.find()
    .sort({ updatedAt: -1, _id: -1 })
    .exec();
  return playlists.map(toPlaylistDTO);
}

export async function getPlaylist(id: string): Promise<PlaylistDetail> {
  const playlist = await findPlaylistOrThrow(id);
  const tracks = await TrackModel.find({ _id: { $in: playlist.trackIds } }).exec();
  const byId = new Map(tracks.map((track) => [track._id.toString(), track]));
  const ordered = playlist.trackIds
    .map((trackId) => byId.get(trackId.toString()))
    .filter((track): track is NonNullable<typeof track> => track !== undefined)
    .map(toTrackDTO);
  return { playlist: toPlaylistDTO(playlist), tracks: ordered };
}

export async function createPlaylist(input: CreatePlaylistInput): Promise<PlaylistDTO> {
  const playlist = await PlaylistModel.create({
    name: input.name,
    ...(input.description !== undefined ? { description: input.description } : {}),
  });
  return toPlaylistDTO(playlist);
}

export async function updatePlaylist(
  id: string,
  input: UpdatePlaylistInput,
): Promise<PlaylistDTO> {
  const set: Partial<Pick<PlaylistDoc, 'name' | 'description'>> = {};
  if (input.name !== undefined) set.name = input.name;
  if (input.description !== undefined) set.description = input.description;

  const playlist = await PlaylistModel.findByIdAndUpdate(
    toObjectId(id),
    { $set: set },
    { returnDocument: 'after', runValidators: true },
  ).exec();
  if (!playlist) throw playlistNotFound();
  return toPlaylistDTO(playlist);
}

export async function deletePlaylist(id: string): Promise<void> {
  const deleted = await PlaylistModel.findByIdAndDelete(toObjectId(id)).exec();
  if (!deleted) throw playlistNotFound();
}

export async function addTrackToPlaylist(
  playlistId: string,
  trackId: string,
): Promise<PlaylistDTO> {
  await findPlaylistOrThrow(playlistId);
  await assertTracksExist([trackId]);
  const playlist = await PlaylistModel.findByIdAndUpdate(
    toObjectId(playlistId),
    { $addToSet: { trackIds: toObjectId(trackId) } },
    { returnDocument: 'after', runValidators: true },
  ).exec();
  if (!playlist) throw playlistNotFound();
  return toPlaylistDTO(playlist);
}

export async function removeTrackFromPlaylist(
  playlistId: string,
  trackId: string,
): Promise<PlaylistDTO> {
  const playlist = await PlaylistModel.findByIdAndUpdate(
    toObjectId(playlistId),
    { $pull: { trackIds: toObjectId(trackId) } },
    { returnDocument: 'after', runValidators: true },
  ).exec();
  if (!playlist) throw playlistNotFound();
  return toPlaylistDTO(playlist);
}

export async function setPlaylistTracks(
  playlistId: string,
  trackIds: string[],
): Promise<PlaylistDTO> {
  const playlist = await findPlaylistOrThrow(playlistId);
  await assertTracksExist(trackIds);
  playlist.set(
    'trackIds',
    trackIds.map((id) => toObjectId(id)),
  );
  await playlist.save();
  return toPlaylistDTO(playlist);
}

/** Called after a track is deleted so no playlist retains a dangling reference. */
export async function removeTrackFromAllPlaylists(trackId: string): Promise<void> {
  await PlaylistModel.updateMany(
    { trackIds: toObjectId(trackId) },
    { $pull: { trackIds: toObjectId(trackId) } },
  ).exec();
}

export { findPlaylistOrThrow };
