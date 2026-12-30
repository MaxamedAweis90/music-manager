import type { JobAcceptedResponse, StorageAction, TrackStorageState } from './tracks';
import { apiRequest } from './http';

export type ReconcileFileKind = 'audio' | 'cover';

export interface OrphanLocalFile {
  kind: ReconcileFileKind;
  file: string;
  sizeBytes: number;
}

export interface OrphanGridFSFile {
  kind: ReconcileFileKind;
  id: string;
  filename: string;
  sizeBytes: number;
}

export interface MissingLocalFile {
  kind: ReconcileFileKind;
  trackId: string;
  file: string;
}

export interface MissingGridFSFile {
  kind: ReconcileFileKind;
  trackId: string;
  id: string;
}

export interface ReconcileReport {
  scannedAt: string;
  trackCount: number;
  scanned: {
    localAudioFiles: number;
    localCoverFiles: number;
    gridfsAudioFiles: number;
    gridfsCoverFiles: number;
  };
  orphans: {
    local: OrphanLocalFile[];
    gridfs: OrphanGridFSFile[];
  };
  missing: {
    local: MissingLocalFile[];
    gridfs: MissingGridFSFile[];
  };
  summary: {
    orphanLocal: number;
    orphanGridfs: number;
    missingLocal: number;
    missingGridfs: number;
  };
}

export interface ReconcileActions {
  quarantinedLocal: Array<OrphanLocalFile & { quarantineFile: string }>;
  deletedGridfs: Array<{ kind: ReconcileFileKind; id: string }>;
  errors: Array<{ kind: string; target: string; message: string }>;
}

export interface ReconcileJobResult {
  apply: boolean;
  report: ReconcileReport;
  actions: ReconcileActions;
}

export interface BulkSyncEntry {
  trackId: string;
  status: 'succeeded' | 'failed';
  storageState?: TrackStorageState;
  error?: { code: string; message: string };
}

export interface BulkSyncResult {
  action: StorageAction;
  total: number;
  succeeded: number;
  failed: number;
  skipped: number;
  entries: BulkSyncEntry[];
}

export const storageApi = {
  bulk(input: { action: StorageAction; trackIds?: string[] }): Promise<JobAcceptedResponse> {
    return apiRequest<JobAcceptedResponse>('/storage/bulk', {
      method: 'POST',
      body: input,
    });
  },

  reconcile(apply = false): Promise<JobAcceptedResponse> {
    return apiRequest<JobAcceptedResponse>('/storage/reconcile', {
      method: 'POST',
      body: { apply },
    });
  },
};
