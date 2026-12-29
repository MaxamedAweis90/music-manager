import mongoose, { type Types } from 'mongoose';

export type TrackSort = 'createdAt:desc' | 'createdAt:asc';

export interface TrackCursor {
  createdAt: Date;
  id: Types.ObjectId;
}

interface EncodedTrackCursor {
  v: 1;
  createdAt: string;
  id: string;
}

const HEX_OBJECT_ID = /^[0-9a-f]{24}$/i;

export function encodeTrackCursor(cursor: TrackCursor): string {
  const payload: EncodedTrackCursor = {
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
    const candidate = parsed as Partial<EncodedTrackCursor>;
    if (candidate.v !== 1) return null;
    if (typeof candidate.createdAt !== 'string' || typeof candidate.id !== 'string') return null;
    if (!HEX_OBJECT_ID.test(candidate.id)) return null;
    const createdAt = new Date(candidate.createdAt);
    if (Number.isNaN(createdAt.getTime())) return null;
    return {
      createdAt: new Date(createdAt.toISOString()),
      id: new mongoose.Types.ObjectId(candidate.id),
    };
  } catch {
    return null;
  }
}

export function isValidTrackCursor(value: string): boolean {
  return decodeTrackCursor(value) !== null;
}

/**
 * Keyset predicate for the `(createdAt, _id)` ordering. The id tiebreaker
 * keeps pagination stable when multiple tracks share the same timestamp.
 */
export function buildTrackCursorFilter(
  cursor: TrackCursor,
  sort: TrackSort,
): { $or: Array<Record<string, unknown>> } {
  const comparator = sort === 'createdAt:desc' ? '$lt' : '$gt';
  return {
    $or: [
      { createdAt: { [comparator]: cursor.createdAt } },
      { createdAt: cursor.createdAt, _id: { [comparator]: cursor.id } },
    ],
  };
}
