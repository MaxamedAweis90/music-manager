import { useEffect, useRef, useState } from 'react';
import { subscribeJobEvents, type JobError, type JobEvent, type JobEventType } from '../api/jobs';
import { getErrorMessage } from '../lib/errors';

export interface JobProgressState {
  jobId: string | null;
  status: JobEventType | 'idle';
  stage: string;
  progress: number;
  message: string | null;
  trackId: string | null;
  error: JobError | null;
  streamError: string | null;
}

export interface JobStreamCallbacks {
  onCompleted?: (event: JobEvent) => void;
  onFailed?: (event: JobEvent) => void;
  onError?: (error: unknown) => void;
}

function initialState(jobId: string | null): JobProgressState {
  return {
    jobId,
    status: jobId ? 'queued' : 'idle',
    stage: jobId ? 'queued' : '',
    progress: 0,
    message: null,
    trackId: null,
    error: null,
    streamError: null,
  };
}

function stateFromEvent(jobId: string, event: JobEvent): JobProgressState {
  return {
    jobId,
    status: event.type,
    stage: event.stage,
    progress: event.progress,
    message: event.message ?? null,
    trackId: event.trackId ?? null,
    error: event.error ?? null,
    streamError: null,
  };
}

export function isProgressActive(state: JobProgressState): boolean {
  return (
    state.jobId !== null &&
    state.status !== 'completed' &&
    state.status !== 'failed' &&
    state.status !== 'idle'
  );
}

/**
 * Subscribes to a job's SSE stream and exposes its latest progress. Terminal
 * events invoke the matching callback exactly once per job id.
 */
export function useJobStream(
  jobId: string | null,
  callbacks: JobStreamCallbacks = {},
): JobProgressState & { isActive: boolean } {
  const [state, setState] = useState<JobProgressState>(() => initialState(jobId));
  const callbacksRef = useRef(callbacks);

  useEffect(() => {
    callbacksRef.current = callbacks;
  });

  useEffect(() => {
    if (!jobId) return;

    let closed = false;
    let terminalHandled = false;

    const unsubscribe = subscribeJobEvents(jobId, {
      onEvent(event) {
        if (closed) return;
        setState(stateFromEvent(jobId, event));
        if (terminalHandled) return;
        if (event.type === 'completed') {
          terminalHandled = true;
          callbacksRef.current.onCompleted?.(event);
        } else if (event.type === 'failed') {
          terminalHandled = true;
          callbacksRef.current.onFailed?.(event);
        }
      },
      onError(error) {
        if (closed || terminalHandled) return;
        terminalHandled = true;
        setState((previous) => ({
          ...(previous.jobId === jobId ? previous : initialState(jobId)),
          streamError: getErrorMessage(error),
        }));
        callbacksRef.current.onError?.(error);
      },
    });

    return () => {
      closed = true;
      unsubscribe();
    };
  }, [jobId]);

  const current = state.jobId === jobId ? state : initialState(jobId);
  return { ...current, isActive: isProgressActive(current) };
}
