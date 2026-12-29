import { describe, expect, it } from 'vitest';
import { AppError } from '../src/errors/AppError.js';
import type { TrackStorageState } from '../src/models/Track.js';
import {
  canTransition,
  invalidTransitionError,
  isActionAllowed,
  nextState,
  planStorageAction,
  resolveStorageSteps,
  type StorageAction,
} from '../src/services/storage/stateMachine.js';

const STATES: TrackStorageState[] = ['local_only', 'synced', 'db_only'];
const ACTIONS: StorageAction[] = ['push', 'pull', 'offload'];

describe('storage state machine', () => {
  it('has the exact primitive transition table', () => {
    const expected: Record<string, string | null> = {
      'local_only:push': 'synced',
      'local_only:pull': null,
      'local_only:offload': null,
      'synced:push': 'synced',
      'synced:pull': 'synced',
      'synced:offload': 'db_only',
      'db_only:push': null,
      'db_only:pull': 'synced',
      'db_only:offload': 'db_only',
    };

    for (const state of STATES) {
      for (const action of ACTIONS) {
        const key = `${state}:${action}`;
        const target = expected[key] ?? null;
        expect(nextState(state, action), key).toBe(target);
        expect(canTransition(state, action), key).toBe(target !== null);
      }
    }
  });

  it('resolves plans including idempotent no-ops', () => {
    expect(planStorageAction('local_only', 'push')).toEqual([
      { index: 0, action: 'push', from: 'local_only', to: 'synced', noop: false },
    ]);
    expect(planStorageAction('synced', 'push')).toEqual([
      { index: 0, action: 'push', from: 'synced', to: 'synced', noop: true },
    ]);
    expect(planStorageAction('synced', 'pull')).toEqual([
      { index: 0, action: 'pull', from: 'synced', to: 'synced', noop: true },
    ]);
    expect(planStorageAction('synced', 'offload')).toEqual([
      { index: 0, action: 'offload', from: 'synced', to: 'db_only', noop: false },
    ]);
    expect(planStorageAction('db_only', 'pull')).toEqual([
      { index: 0, action: 'pull', from: 'db_only', to: 'synced', noop: false },
    ]);
    expect(planStorageAction('db_only', 'offload')).toEqual([
      { index: 0, action: 'offload', from: 'db_only', to: 'db_only', noop: true },
    ]);
  });

  it('expands offload from local_only into push then offload', () => {
    expect(planStorageAction('local_only', 'offload')).toEqual([
      { index: 0, action: 'push', from: 'local_only', to: 'synced', noop: false },
      { index: 1, action: 'offload', from: 'synced', to: 'db_only', noop: false },
    ]);
    expect(isActionAllowed('local_only', 'offload')).toBe(true);
    expect(canTransition('local_only', 'offload')).toBe(false);
  });

  it('rejects every invalid action/state combination', () => {
    const invalid: Array<[TrackStorageState, StorageAction]> = [
      ['local_only', 'pull'],
      ['db_only', 'push'],
    ];
    for (const [state, action] of invalid) {
      expect(planStorageAction(state, action), `${state}:${action}`).toBeNull();
      expect(isActionAllowed(state, action), `${state}:${action}`).toBe(false);
      expect(() => resolveStorageSteps(state, action), `${state}:${action}`).toThrow(
        AppError,
      );
      try {
        resolveStorageSteps(state, action);
      } catch (error) {
        expect(error).toBeInstanceOf(AppError);
        expect((error as AppError).statusCode).toBe(409);
        expect((error as AppError).code).toBe('INVALID_STORAGE_TRANSITION');
      }
    }
  });

  it('reports invalid transitions when allowed actions succeed', () => {
    for (const state of STATES) {
      for (const action of ACTIONS) {
        if (isActionAllowed(state, action)) {
          expect(resolveStorageSteps(state, action).length).toBeGreaterThan(0);
        }
      }
    }
    const error = invalidTransitionError('db_only', 'push');
    expect(error).toBeInstanceOf(AppError);
    expect(error.statusCode).toBe(409);
    expect(error.code).toBe('INVALID_STORAGE_TRANSITION');
    expect(error.message).toBe('Cannot push a track in storage state db_only');
  });
});
