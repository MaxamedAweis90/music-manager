import { AppError } from '../../errors/AppError.js';
import type { TrackStorageState } from '../../models/Track.js';

export const STORAGE_ACTIONS = ['push', 'pull', 'offload'] as const;
export type StorageAction = (typeof STORAGE_ACTIONS)[number];

export interface StorageTransition {
  action: StorageAction;
  from: TrackStorageState;
  to: TrackStorageState;
  noop: boolean;
}

export interface StorageStep extends StorageTransition {
  /** Position in the resolved action plan (combined offload has two steps). */
  index: number;
}

const PRIMITIVE_TRANSITIONS: Record<
  TrackStorageState,
  Partial<Record<StorageAction, { to: TrackStorageState; noop: boolean }>>
> = {
  local_only: {
    push: { to: 'synced', noop: false },
  },
  synced: {
    push: { to: 'synced', noop: true },
    pull: { to: 'synced', noop: true },
    offload: { to: 'db_only', noop: false },
  },
  db_only: {
    pull: { to: 'synced', noop: false },
    offload: { to: 'db_only', noop: true },
  },
};

/**
 * Returns the single legal state-machine transition for a state/action pair.
 * Combined workflows (offload from `local_only`) are resolved by
 * `planStorageAction`, not by this primitive table.
 */
export function nextState(
  from: TrackStorageState,
  action: StorageAction,
): TrackStorageState | null {
  return PRIMITIVE_TRANSITIONS[from][action]?.to ?? null;
}

export function canTransition(
  from: TrackStorageState,
  action: StorageAction,
): boolean {
  return PRIMITIVE_TRANSITIONS[from][action] !== undefined;
}

/**
 * Resolves a requested storage action into the exact sequence of primitive
 * transitions to run. `offload` from `local_only` is the documented combined
 * workflow: push first (`local_only` -> `synced`), then offload
 * (`synced` -> `db_only`). Returns null for invalid transitions.
 */
export function planStorageAction(
  from: TrackStorageState,
  action: StorageAction,
): StorageStep[] | null {
  const primitive = PRIMITIVE_TRANSITIONS[from][action];
  if (primitive) {
    return [
      {
        index: 0,
        action,
        from,
        to: primitive.to,
        noop: primitive.noop,
      },
    ];
  }

  if (action === 'offload' && from === 'local_only') {
    const push = PRIMITIVE_TRANSITIONS.local_only.push;
    const offload = PRIMITIVE_TRANSITIONS.synced.offload;
    if (!push || !offload) return null;
    return [
      { index: 0, action: 'push', from: 'local_only', to: push.to, noop: push.noop },
      { index: 1, action: 'offload', from: 'synced', to: offload.to, noop: offload.noop },
    ];
  }

  return null;
}

export function isActionAllowed(
  from: TrackStorageState,
  action: StorageAction,
): boolean {
  return planStorageAction(from, action) !== null;
}

export function invalidTransitionError(
  from: TrackStorageState,
  action: StorageAction,
): AppError {
  return new AppError(
    409,
    'INVALID_STORAGE_TRANSITION',
    `Cannot ${action} a track in storage state ${from}`,
  );
}

export function resolveStorageSteps(
  from: TrackStorageState,
  action: StorageAction,
): StorageStep[] {
  const plan = planStorageAction(from, action);
  if (!plan) throw invalidTransitionError(from, action);
  return plan;
}
