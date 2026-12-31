const API_BASE_URL = (import.meta.env.VITE_API_BASE_URL ?? '/api/v1').replace(/\/+$/, '');

/** Resolves an API path against the configured API base (used for cookie-authenticated media/SSE URLs). */
export function apiUrl(path: string): string {
  return `${API_BASE_URL}${path}`;
}

export interface ApiErrorEnvelope {
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
}

export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  readonly details?: unknown;

  constructor(status: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

type UnauthenticatedHandler = () => void;

let unauthenticatedHandler: UnauthenticatedHandler | null = null;

/**
 * Called whenever a protected API request comes back 401 UNAUTHENTICATED,
 * so the app can drop cached auth state and send the user to the login page.
 */
export function setUnauthenticatedHandler(handler: UnauthenticatedHandler | null): void {
  unauthenticatedHandler = handler;
}

/** Lets non-JSON transports (such as SSE) report a 401 UNAUTHENTICATED response. */
export function notifyUnauthenticated(): void {
  unauthenticatedHandler?.();
}

export interface ApiRequestOptions {
  method?: 'GET' | 'POST' | 'PATCH' | 'PUT' | 'DELETE';
  body?: unknown;
  signal?: AbortSignal;
  keepalive?: boolean;
}

function defaultMessageForStatus(status: number): string {
  if (status === 401) return 'Your session ended. Please sign in again.';
  if (status === 403) return 'You do not have permission to do that.';
  if (status === 404) return 'That item could not be found.';
  if (status === 429) return 'Too many requests. Please try again shortly.';
  if (status >= 500) return 'The server had a problem. Please try again.';
  return 'Something went wrong. Please try again.';
}

function isErrorEnvelope(value: unknown): value is ApiErrorEnvelope {
  if (typeof value !== 'object' || value === null) return false;
  const error = (value as { error?: unknown }).error;
  if (typeof error !== 'object' || error === null) return false;
  const candidate = error as { code?: unknown; message?: unknown };
  return typeof candidate.code === 'string' && typeof candidate.message === 'string';
}

export async function apiRequest<T>(
  path: string,
  options: ApiRequestOptions = {},
): Promise<T> {
  const method = options.method ?? 'GET';
  const headers = new Headers({ Accept: 'application/json' });
  let body: string | undefined;

  if (options.body !== undefined) {
    headers.set('Content-Type', 'application/json');
    body = JSON.stringify(options.body);
  }

  let response: Response;
  try {
    response = await fetch(apiUrl(path), {
      method,
      credentials: 'include',
      headers,
      body,
      signal: options.signal,
      ...(options.keepalive ? { keepalive: true } : {}),
    });
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw error;
    }
    throw new ApiError(
      0,
      'NETWORK_ERROR',
      'Cannot reach the server. Check that it is running and try again.',
    );
  }

  const isJson = (response.headers.get('content-type') ?? '').includes('application/json');
  let payload: unknown = null;
  if (isJson) {
    try {
      payload = await response.json();
    } catch {
      payload = null;
    }
  }

  if (!response.ok) {
    const envelope = isErrorEnvelope(payload) ? payload.error : null;
    const apiError = new ApiError(
      response.status,
      envelope?.code ?? 'REQUEST_FAILED',
      envelope?.message ?? defaultMessageForStatus(response.status),
      envelope?.details,
    );
    if (response.status === 401 && apiError.code === 'UNAUTHENTICATED') {
      unauthenticatedHandler?.();
    }
    throw apiError;
  }

  return (isJson ? payload : null) as T;
}
