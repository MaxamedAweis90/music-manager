import mongoose, { type Types } from 'mongoose';

export const TRACK_SORTS = [
  'createdAt:desc',
  'createdAt:asc',
  'title:asc',
  'title:desc',
  'artist:asc',
  'artist:desc',
] as const;
export type TrackSort = (typeof TRACK_SORTS)[number];

const SORT_VALUES = new Set<string>(TRACK_SORTS);

export interface TrackCursor {
  createdAt: Date;
  id: Types.ObjectId;
  /** Present on v2 cursors for title/artist ordering. */
  sort?: TrackSort;
  /** Primary sort value for non-timestamp cursors. */
  key?: string;
}

interface EncodedTrackCursorV1 {
  v: 1;
  createdAt: string;
  id: string;
}

interface EncodedTrackCursorV2 {
  v: 2;
  sort: TrackSort;
  key: string;
  id: string;
}

type SortField = 'createdAt' | 'title' | 'artist';

const HEX_OBJECT_ID = /^[0-9a-f]{24}$/i;

function sortFieldOf(sort: TrackSort): SortField {
  return sort.split(':')[0] as SortField;
}

export function encodeTrackCursor(cursor: TrackCursor): string {
  if (
    cursor.sort &&
    cursor.key !== undefined &&
    sortFieldOf(cursor.sort) !== 'createdAt'
  ) {
    const payload: EncodedTrackCursorV2 = {
      v: 2,
      sort: cursor.sort,
      key: cursor.key,
      id: cursor.id.toString(),
    };
    return Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
  }

  const payload: EncodedTrackCursorV1 = {
    v: 1,
    createdAt: cursor.createdAt.toISOString(),
    id: cursor.id.toString(),
  };
  return Buffer.from(JSON.stringify(payload), 'utf8').toString('base64url');
}

export function decodeTrackCursor(value: string): TrackCursor | null {
  if (value.length === 0 || value.length > 512) return null;
  try {
    const decoded = Buffer.from(value, 'base64url').toString('utf8');
    const parsed: unknown = JSON.parse(decoded);
    if (typeof parsed !== 'object' || parsed === null) return null;
    const candidate = parsed as {
      v?: unknown;
      createdAt?: unknown;
      sort?: unknown;
      key?: unknown;
      id?: unknown;
    };
    if (typeof candidate.id !== 'string' || !HEX_OBJECT_ID.test(candidate.id)) return null;
    const id = new mongoose.Types.ObjectId(candidate.id);

    if (candidate.v === 1) {
      if (typeof candidate.createdAt !== 'string') return null;
      const createdAt = new Date(candidate.createdAt);
      if (Number.isNaN(createdAt.getTime())) return null;
      return {
        createdAt: new Date(createdAt.toISOString()),
        id,
      };
    }

    if (candidate.v === 2) {
      if (typeof candidate.sort !== 'string' || !SORT_VALUES.has(candidate.sort)) return null;
      if (typeof candidate.key !== 'string' || candidate.key.length > 500) return null;
      return {
        createdAt: new Date(0),
        id,
        sort: candidate.sort as TrackSort,
        key: candidate.key,
      };
    }

    return null;
  } catch {
    return null;
  }
}

export function isValidTrackCursor(value: string): boolean {
  return decodeTrackCursor(value) !== null;
}

/**
 * A cursor must belong to the same ordering family as the requested sort.
 * Legacy v1 cursors are timestamp cursors and only fit createdAt sorts.
 */
export function cursorMatchesSort(cursor: TrackCursor, sort: TrackSort): boolean {
  const requestedField = sortFieldOf(sort);
  if (!cursor.sort) return requestedField === 'createdAt';
  if (requestedField === 'createdAt') return sortFieldOf(cursor.sort) === 'createdAt';
  return cursor.sort === sort && typeof cursor.key === 'string';
}

/**
 * Keyset predicate for the `(sortField, _id)` ordering. The id tiebreaker
 * keeps pagination stable when multiple tracks share the same sort value.
 */
export function buildTrackCursorFilter(
  cursor: TrackCursor,
  sort: TrackSort,
): { $or: Array<Record<string, unknown>> } {
  const field = sortFieldOf(sort);
  const comparator = sort.endsWith(':desc') ? '$lt' : '$gt';

  if (field === 'createdAt') {
    return {
      $or: [
        { createdAt: { [comparator]: cursor.createdAt } },
        { createdAt: cursor.createdAt, _id: { [comparator]: cursor.id } },
      ],
    };
  }

  const key = cursor.key ?? '';
  return {
    $or: [
      { [field]: { [comparator]: key } },
      { [field]: key, _id: { [comparator]: cursor.id } },
    ],
  };
}
