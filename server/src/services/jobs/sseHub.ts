export type JobEventType = 'queued' | 'downloading' | 'transcoding' | 'completed' | 'failed';

export interface JobErrorPayload {
  code: string;
  message: string;
}

export interface JobEvent {
  type: JobEventType;
  jobId: string;
  stage: string;
  progress: number;
  message?: string | null;
  trackId?: string | null;
  error?: JobErrorPayload | null;
}

export type JobEventListener = (event: JobEvent) => void;

export interface JobEventHub {
  subscribe(jobId: string, listener: JobEventListener): () => void;
  publish(event: JobEvent): void;
  listenerCount(jobId: string): number;
  clear(): void;
}

export function createJobEventHub(): JobEventHub {
  const listenersByJob = new Map<string, Set<JobEventListener>>();

  return {
    subscribe(jobId, listener) {
      let set = listenersByJob.get(jobId);
      if (!set) {
        set = new Set();
        listenersByJob.set(jobId, set);
      }
      set.add(listener);
      return () => {
        const current = listenersByJob.get(jobId);
        if (!current) return;
        current.delete(listener);
        if (current.size === 0) listenersByJob.delete(jobId);
      };
    },

    publish(event) {
      const listeners = listenersByJob.get(event.jobId);
      if (!listeners) return;
      for (const listener of [...listeners]) {
        try {
          listener(event);
        } catch {
          // A broken SSE client must never break job processing.
        }
      }
    },

    listenerCount(jobId) {
      return listenersByJob.get(jobId)?.size ?? 0;
    },

    clear() {
      listenersByJob.clear();
    },
  };
}

export function serializeJobEvent(event: JobEvent): Record<string, unknown> {
  return {
    jobId: event.jobId,
    stage: event.stage,
    progress: event.progress,
    ...(event.message ? { message: event.message } : {}),
    ...(event.trackId ? { trackId: event.trackId } : {}),
    ...(event.error ? { error: event.error } : {}),
  };
}
