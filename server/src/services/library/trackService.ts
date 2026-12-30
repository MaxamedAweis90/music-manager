import { Types, type HydratedDocument, type QueryFilter } from 'mongoose';
import { AppError } from '../../errors/AppError.js';
import {
  TrackModel,
  type TrackDoc,
  type TrackStorageState,
} from '../../models/Track.js';
import {
  buildTrackCursorFilter,
  encodeTrackCursor,
  type TrackCursor,
  type TrackSort,
} from './cursor.js';

type TrackSortField = 'createdAt' | 'title' | 'artist';

function sortField(sort: TrackSort): TrackSortField {
  return sort.split(':')[0] as TrackSortField;
}

function sortDirection(sort: TrackSort): 1 | -1 {
  return sort.endsWith(':desc') ? -1 : 1;
}
import { toTrackDTO, type TrackDTO } from './trackDto.js';

const TRACK_NOT_FOUND_MESSAGE = 'Track not found';
const MAX_LIST_LIMIT = 100;

export interface ListTracksInput {
  limit: number;
  sort: TrackSort;
  cursor?: TrackCursor;
  q?: string;
  storageState?: TrackStorageState;
  categoryId?: string;
}

export interface ListTracksResult {
  items: TrackDTO[];
  nextCursor: string | null;
}

export interface UpdateTrackInput {
  title?: string;
  artist?: string;
  album?: string;
  categoryIds?: string[];
}

function trackNotFound(): AppError {
  return new AppError(404, 'TRACK_NOT_FOUND', TRACK_NOT_FOUND_MESSAGE);
}

function toObjectId(value: string): Types.ObjectId {
  return new Types.ObjectId(value);
}

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

async function findTrackOrThrow(id: string): Promise<HydratedDocument<TrackDoc>> {
  const track = await TrackModel.findById(toObjectId(id)).exec();
  if (!track) throw trackNotFound();
  return track;
}

export async function listTracks(input: ListTracksInput): Promise<ListTracksResult> {
  const limit = Math.min(Math.max(input.limit, 1), MAX_LIST_LIMIT);
  const baseFilter: QueryFilter<TrackDoc> = {};

  if (input.storageState) baseFilter.storageState = input.storageState;
  if (input.categoryId) baseFilter.categoryIds = toObjectId(input.categoryId);
  if (input.q) {
    const pattern = new RegExp(escapeRegex(input.q), 'i');
    baseFilter.$or = [{ title: pattern }, { artist: pattern }, { album: pattern }];
  }

  const filter: QueryFilter<TrackDoc> = input.cursor
    ? { $and: [baseFilter, buildTrackCursorFilter(input.cursor, input.sort)] }
    : baseFilter;

  const field = sortField(input.sort);
  const direction = sortDirection(input.sort);
  const docs = await TrackModel.find(filter)
    .sort({ [field]: direction, _id: direction })
    .limit(limit + 1)
    .exec();

  const hasMore = docs.length > limit;
  const page = hasMore ? docs.slice(0, limit) : docs;
  const last = page.at(-1);
  let nextCursor: string | null = null;
  if (hasMore && last) {
    if (field === 'createdAt') {
      nextCursor = encodeTrackCursor({ createdAt: last.createdAt, id: last._id });
    } else {
      nextCursor = encodeTrackCursor({
        createdAt: last.createdAt,
        id: last._id,
        sort: input.sort,
        key: last[field],
      });
    }
  }

  return { items: page.map(toTrackDTO), nextCursor };
}

export async function getTrack(id: string): Promise<TrackDTO> {
  const track = await findTrackOrThrow(id);
  return toTrackDTO(track);
}

export async function updateTrack(id: string, updates: UpdateTrackInput): Promise<TrackDTO> {
  const set: Partial<Record<keyof TrackDoc, unknown>> = {};
  if (updates.title !== undefined) set.title = updates.title;
  if (updates.artist !== undefined) set.artist = updates.artist;
  if (updates.album !== undefined) set.album = updates.album;
  if (updates.categoryIds !== undefined) {
    set.categoryIds = updates.categoryIds.map(toObjectId);
  }

  const track = await TrackModel.findByIdAndUpdate(
    toObjectId(id),
    { $set: set },
    { returnDocument: 'after', runValidators: true },
  ).exec();
  if (!track) throw trackNotFound();
  return toTrackDTO(track);
}

export async function deleteTrackMetadata(id: string): Promise<void> {
  const deleted = await TrackModel.findByIdAndDelete(toObjectId(id)).exec();
  if (!deleted) throw trackNotFound();
}
