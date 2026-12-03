import type { UserDetail } from '@im/shared';
import { vi } from 'vitest';

export interface MockRequest {
  method: string;
  /** Path below `/api/v1`, without the query string. */
  path: string;
  query: URLSearchParams;
  params: Record<string, string>;
  body: unknown;
}

export interface MockResponse {
  status?: number;
  body?: unknown;
  headers?: Record<string, string>;
}

export type MockHandler = (req: MockRequest) => MockResponse | Promise<MockResponse>;

export interface MockCall {
  method: string;
  path: string;
  query: URLSearchParams;
  body: unknown;
}

function compile(route: string): { method: string; regex: RegExp; names: string[] } {
  const [method, pattern] = route.split(' ') as [string, string];
  const names: string[] = [];
  const source = pattern.replace(/:([A-Za-z]+)/g, (_m, name: string) => {
    names.push(name);
    return '([^/]+)';
  });
  return { method, regex: new RegExp(`^${source}$`), names };
}

/**
 * Replaces `fetch` with an in-memory fake of the API. Handlers are keyed `"METHOD /path/:param"`.
 * Unmatched requests answer `404 NOT_FOUND`. Returns the list of calls made, for assertions.
 */
export function mockApi(handlers: Record<string, MockHandler>) {
  const routes = Object.entries(handlers).map(([route, handler]) => ({ ...compile(route), handler }));
  const calls: MockCall[] = [];

  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = new URL(String(input), 'http://localhost');
    const path = url.pathname.replace(/^\/api\/v1/, '');
    const method = (init?.method ?? 'GET').toUpperCase();
    const body = init?.body ? (JSON.parse(String(init.body)) as unknown) : undefined;
    calls.push({ method, path, query: url.searchParams, body });

    for (const route of routes) {
      if (route.method !== method) continue;
      const match = route.regex.exec(path);
      if (!match) continue;
      const params = Object.fromEntries(route.names.map((n, i) => [n, match[i + 1] ?? '']));
      const res = await route.handler({ method, path, query: url.searchParams, params, body });
      const status = res.status ?? 200;
      if (status === 204) return new Response(null, { status, headers: res.headers });
      return Response.json(res.body ?? {}, { status, headers: res.headers });
    }
    return Response.json(
      { error: { code: 'NOT_FOUND', message: `No mock for ${method} ${path}`, details: {} } },
      { status: 404 },
    );
  });
  vi.stubGlobal('fetch', fetchMock);

  return {
    calls,
    fetchMock,
    callsTo: (method: string, path: string) => calls.filter((c) => c.method === method && c.path === path),
  };
}

/** Standard error response body. */
export function errorResponse(
  status: number,
  code: string,
  message = code,
  details: Record<string, unknown> = {},
  headers?: Record<string, string>,
): MockResponse {
  return { status, body: { error: { code, message, details } }, headers };
}

export function makeUser(overrides: Partial<UserDetail> = {}): UserDetail {
  return {
    id: '11111111-1111-4111-8111-111111111111',
    name: 'Test User',
    email: 'test@example.test',
    appRole: 'MEMBER',
    isActive: true,
    mustChangePassword: false,
    lastLoginAt: '2026-12-01T10:00:00.000Z',
    deactivatedAt: null,
    createdAt: '2026-11-01T10:00:00.000Z',
    ...overrides,
  };
}
