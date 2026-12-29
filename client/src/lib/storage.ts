import type { StorageAction, TrackStorageState } from '../api/tracks';

export interface StorageStateInfo {
  label: string;
  description: string;
  tone: 'signal' | 'spruce' | 'neutral';
  dotClass: string;
}

export const STORAGE_STATE_INFO: Record<TrackStorageState, StorageStateInfo> = {
  local_only: {
    label: 'Local only',
    description: 'Audio lives only on this server’s local disk.',
    tone: 'signal',
    dotClass: 'bg-ember shadow-[0_0_10px_rgba(255,181,110,0.8)]',
  },
  synced: {
    label: 'Synced',
    description: 'Verified copies exist both locally and in MongoDB GridFS.',
    tone: 'spruce',
    dotClass: 'bg-success shadow-[0_0_10px_rgba(142,240,200,0.8)]',
  },
  db_only: {
    label: 'DB only',
    description: 'Audio lives only in MongoDB GridFS.',
    tone: 'neutral',
    dotClass: 'bg-rose shadow-[0_0_10px_rgba(255,92,130,0.8)]',
  },
};

export const STORAGE_ACTION_INFO: Record<
  StorageAction,
  { label: string; busyLabel: string; title: string; successTitle: string }
> = {
  push: {
    label: 'Push',
    busyLabel: 'Pushing…',
    title: 'Push verified audio to MongoDB GridFS',
    successTitle: 'Pushed to database',
  },
  pull: {
    label: 'Pull',
    busyLabel: 'Pulling…',
    title: 'Download verified audio to local disk',
    successTitle: 'Pulled to local disk',
  },
  offload: {
    label: 'Offload',
    busyLabel: 'Offloading…',
    title: 'Verify the GridFS copy, then remove local files',
    successTitle: 'Offloaded local files',
  },
};

/**
 * Storage buttons that make a real state change in the current state.
 * `synced` push/pull and `db_only` offload are idempotent server-side no-ops,
 * so they are not presented as actions.
 */
export function availableStorageActions(state: TrackStorageState): StorageAction[] {
  switch (state) {
    case 'local_only':
      return ['push', 'offload'];
    case 'synced':
      return ['offload'];
    case 'db_only':
      return ['pull'];
  }
}
