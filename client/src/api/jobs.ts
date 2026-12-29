import { ApiError, apiRequest, apiUrl, notifyUnauthenticated } from './http';

export const JOB_EVENT_TYPES = [
  'queued',
  'downloading',
  'transcoding',
  'completed',
  'failed',
] as const;
export type JobEventType = (typeof JOB_EVENT_TYPES)[number];

export interface JobError {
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
  error?: JobError | null;
}

export interface JobDTO {
  id: string;
  type: string;
  status: string;
  stage: string | null;
  progress: number | null;
  message: string | null;
  trackId: string | null;
  result: Record<string, unknown> | null;
  error: JobError | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
}

export const jobsApi = {
  get(id: string, signal?: AbortSignal): Promise<{ job: JobDTO }> {
    return apiRequest<{ job: JobDTO }>(`/jobs/${encodeURIComponent(id)}`, { signal });
  },
};

export interface JobStreamHandlers {
  onEvent: (event: JobEvent) => void;
  onError?: (error: unknown) => void;
}

function isJobEventType(value: string): value is JobEventType {
  return (JOB_EVENT_TYPES as readonly string[]).includes(value);
}

function parseSseFrame(frame: string): JobEvent | null {
  let eventName = '';
  const dataLines: string[] = [];

  for (const rawLine of frame.split(/\r?\n/)) {
    if (!rawLine || rawLine.startsWith(':')) continue;
    const separator = rawLine.indexOf(':');
    const field = separator === -1 ? rawLine : rawLine.slice(0, separator);
    let value = separator === -1 ? '' : rawLine.slice(separator + 1);
    if (value.startsWith(' ')) value = value.slice(1);
    if (field === 'event') eventName = value;
    else if (field === 'data') dataLines.push(value);
  }

  if (!eventName || !isJobEventType(eventName) || dataLines.length === 0) return null;

  let payload: unknown;
  try {
    payload = JSON.parse(dataLines.join('\n'));
  } catch {
    return null;
  }
  if (typeof payload !== 'object' || payload === null) return null;

  const record = payload as Record<string, unknown>;
  const progress =
    typeof record.progress === 'number' && Number.isFinite(record.progress)
      ? Math.max(0, Math.min(100, record.progress))
      : 0;

  return {
    type: eventName,
    jobId: typeof record.jobId === 'string' ? record.jobId : '',
    stage: typeof record.stage === 'string' ? record.stage : eventName,
    progress,
    ...(typeof record.message === 'string' ? { message: record.message } : {}),
    ...(typeof record.trackId === 'string' ? { trackId: record.trackId } : {}),
    ...(isJobError(record.error) ? { error: record.error } : {}),
  };
}

function isJobError(value: unknown): value is JobError {
  if (typeof value !== 'object' || value === null) return false;
  const record = value as Record<string, unknown>;
  return typeof record.code === 'string' && typeof record.message === 'string';
}

async function errorFromResponse(response: Response): Promise<ApiError> {
  let code = 'REQUEST_FAILED';
  let message = 'The job progress stream failed.';
  try {
    const payload = (await response.json()) as {
      error?: { code?: unknown; message?: unknown };
    };
    if (typeof payload.error?.code === 'string') code = payload.error.code;
    if (typeof payload.error?.message === 'string') message = payload.error.message;
  } catch {
    // Keep the generic message when the body is not JSON.
  }
  return new ApiError(response.status, code, message);
}

/**
 * Opens the authenticated SSE job stream with `fetch` so a 401 response can be
 * detected (EventSource hides the status) and surfaced through the app's
 * unauthenticated handler. Returns an unsubscribe/abort function.
 */
export function subscribeJobEvents(jobId: string, handlers: JobStreamHandlers): () => void {
  const controller = new AbortController();
  let closed = false;

  void (async () => {
    try {
      const response = await fetch(apiUrl(`/jobs/${encodeURIComponent(jobId)}/events`), {
        method: 'GET',
        credentials: 'include',
        headers: { Accept: 'text/event-stream' },
        signal: controller.signal,
      });

      if (!response.ok) {
        const error = await errorFromResponse(response);
        if (response.status === 401) {
          notifyUnauthenticated();
        }
        if (!closed) handlers.onError?.(error);
        return;
      }

      if (!response.body) {
        throw new ApiError(0, 'STREAM_UNAVAILABLE', 'Job progress stream is unavailable.');
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';

      while (!closed) {
        const { value, done } = await reader.read();
        if (done) break;
        buffer += decoder.decode(value, { stream: true });
        buffer = buffer.replace(/\r\n/g, '\n');

        let boundary = buffer.indexOf('\n\n');
        while (boundary !== -1) {
          const frame = buffer.slice(0, boundary);
          buffer = buffer.slice(boundary + 2);
          const event = parseSseFrame(frame);
          if (event && !closed) {
            handlers.onEvent(event);
            if (event.type === 'completed' || event.type === 'failed') {
              closed = true;
              await reader.cancel().catch(() => undefined);
              return;
            }
          }
          boundary = buffer.indexOf('\n\n');
        }
      }

      if (!closed) {
        handlers.onError?.(
          new ApiError(0, 'STREAM_INTERRUPTED', 'The job progress stream ended unexpectedly.'),
        );
      }
    } catch (error) {
      if (closed) return;
      if (error instanceof DOMException && error.name === 'AbortError') return;
      handlers.onError?.(error);
    }
  })();

  return () => {
    closed = true;
    controller.abort();
  };
}
