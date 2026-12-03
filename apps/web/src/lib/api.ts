import type { ErrorBody } from '@im/shared';

export const API_BASE = '/api/v1';

/** Error thrown for every failed API call (plan section 3.4). */
export class ApiError extends Error {
  constructor(
    public readonly status: number,
    public readonly code: string,
    message: string,
    public readonly details: Record<string, unknown> = {},
    /** Seconds from the `Retry-After` header (429 responses), if present. */
    public readonly retryAfterSeconds?: number,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

function isErrorBody(value: unknown): value is ErrorBody {
  if (typeof value !== 'object' || value === null || !('error' in value)) return false;
  const error = (value as { error: unknown }).error;
  return (
    typeof error === 'object' && error !== null && typeof (error as { code?: unknown }).code === 'string'
  );
}

type UnauthorizedHandler = (info: { path: string }) => void;
let unauthorizedHandler: UnauthorizedHandler | undefined;

/**
 * Registers the function called on every `401` response (UC-3): the app clears the query cache and
 * navigates to `/login`. Pass `undefined` to unregister.
 */
export function setUnauthorizedHandler(handler: UnauthorizedHandler | undefined): void {
  unauthorizedHandler = handler;
}

async function request<T>(method: string, path: string, body?: unknown, signal?: AbortSignal): Promise<T> {
  const headers: Record<string, string> = { Accept: 'application/json' };
  if (body !== undefined) headers['Content-Type'] = 'application/json';

  let res: Response;
  try {
    res = await fetch(`${API_BASE}${path}`, {
      method,
      credentials: 'include',
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
      signal,
    });
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') throw err;
    throw new ApiError(0, 'NETWORK_ERROR', 'Could not reach the server');
  }

  if (res.ok) {
    if (res.status === 204) return undefined as T;
    try {
      return (await res.json()) as T;
    } catch {
      throw new ApiError(res.status, 'UNKNOWN', 'The server sent an unreadable response');
    }
  }

  let parsed: unknown;
  try {
    parsed = await res.json();
  } catch {
    parsed = undefined;
  }
  const retryHeader = res.headers.get('Retry-After');
  const retryAfter = retryHeader !== null && /^\d+$/.test(retryHeader) ? Number(retryHeader) : undefined;

  const error = isErrorBody(parsed)
    ? new ApiError(
        res.status,
        parsed.error.code,
        parsed.error.message,
        parsed.error.details ?? {},
        retryAfter,
      )
    : new ApiError(res.status, 'UNKNOWN', res.statusText || `Request failed (${res.status})`, {}, retryAfter);

  if (res.status === 401) unauthorizedHandler?.({ path });
  throw error;
}

/** The only way the web app talks to the server (CONTEXT.md section 6.8). */
export const api = {
  get: <T>(path: string, signal?: AbortSignal) => request<T>('GET', path, undefined, signal),
  post: <T>(path: string, body?: unknown) => request<T>('POST', path, body),
  patch: <T>(path: string, body?: unknown) => request<T>('PATCH', path, body),
  put: <T>(path: string, body?: unknown) => request<T>('PUT', path, body),
  delete: <T>(path: string) => request<T>('DELETE', path),
};
