import { Types } from 'mongoose';
import { AppError } from '../../errors/AppError.js';
import { TrackModel } from '../../models/Track.js';
import { planStorageAction, type StorageAction } from './stateMachine.js';
import type { TrackStorageState } from '../../models/Track.js';

export const MAX_BULK_TRACKS = 500;

export interface BulkSyncSelection {
  trackIds: string[];
  skipped: number;
}

function toObjectId(value: string): Types.ObjectId {
  return new Types.ObjectId(value);
}

/**
 * Resolves a bulk storage request against the library. Unknown explicit ids
 * are rejected, the per-job track count is capped, and tracks whose current
 * state cannot perform the requested action are skipped and counted.
 */
export async function resolveBulkSyncSelection(
  action: StorageAction,
  trackIds?: string[],
): Promise<BulkSyncSelection> {
  if (trackIds && trackIds.length > MAX_BULK_TRACKS) {
    throw new AppError(
      400,
      'BULK_LIMIT_EXCEEDED',
      `Select at most ${MAX_BULK_TRACKS} tracks per bulk operation`,
      { max: MAX_BULK_TRACKS, received: trackIds.length },
    );
  }

  let selected: Array<{ id: string; storageState: string }>;

  if (trackIds) {
    const objectIds = trackIds.map(toObjectId);
    const docs = await TrackModel.find({ _id: { $in: objectIds } })
      .select({ _id: 1, storageState: 1 })
      .lean()
      .exec();
    const found = new Map(
      docs.map((doc) => [doc._id.toString().toLowerCase(), doc.storageState]),
    );
    const missing = trackIds.filter((id) => !found.has(id.toLowerCase()));
    if (missing.length > 0) {
      throw new AppError(
        400,
        'UNKNOWN_TRACK_IDS',
        'One or more tracks do not exist',
        { trackIds: missing },
      );
    }
    selected = trackIds.map((id) => ({
      id: id.toLowerCase(),
      storageState: found.get(id.toLowerCase())!,
    }));
  } else {
    const docs = await TrackModel.find()
      .select({ _id: 1, storageState: 1 })
      .lean()
      .exec();
    if (docs.length > MAX_BULK_TRACKS) {
      throw new AppError(
        400,
        'BULK_LIMIT_EXCEEDED',
        `Library has more than ${MAX_BULK_TRACKS} tracks; select tracks explicitly`,
        { max: MAX_BULK_TRACKS, received: docs.length },
      );
    }
    selected = docs.map((doc) => ({
      id: doc._id.toString(),
      storageState: doc.storageState,
    }));
  }

  const eligible: string[] = [];
  for (const track of selected) {
    const plan = planStorageAction(track.storageState as TrackStorageState, action);
    if (plan && plan.some((step) => !step.noop)) {
      eligible.push(track.id);
    }
  }

  if (eligible.length === 0) {
    throw new AppError(
      409,
      'NO_ELIGIBLE_TRACKS',
      `No selected tracks can ${action} in their current storage state`,
    );
  }

  return { trackIds: eligible, skipped: selected.length - eligible.length };
}
