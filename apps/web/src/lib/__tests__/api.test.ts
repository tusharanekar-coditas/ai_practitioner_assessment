import { describe, expect, it, vi } from 'vitest';
import { ApiError, api, setUnauthorizedHandler } from '../api';

function mockFetch(response: Response | Error) {
  const fn = vi.fn(async () => {
    if (response instanceof Error) throw response;
    return response;
  });
  vi.stubGlobal('fetch', fn);
  return fn;
}

describe('api client', () => {
  it('TC-0.7-01 sends credentials: include and a JSON Accept header', async () => {
    const fetchMock = mockFetch(Response.json({ ok: true }));
    await expect(api.get('/x')).resolves.toEqual({ ok: true });
    expect(fetchMock).toHaveBeenCalledOnce();
    const [url, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe('/api/v1/x');
    expect(init.credentials).toBe('include');
    expect(init.headers).toMatchObject({ Accept: 'application/json' });
  });

  it('sends a JSON body with a Content-Type header', async () => {
    const fetchMock = mockFetch(Response.json({}));
    await api.post('/x', { a: 1 });
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect(init.method).toBe('POST');
    expect(init.body).toBe('{"a":1}');
    expect(init.headers).toMatchObject({ 'Content-Type': 'application/json' });
  });

  it('returns undefined for 204', async () => {
    mockFetch(new Response(null, { status: 204 }));
    await expect(api.post('/auth/logout')).resolves.toBeUndefined();
  });

  it('TC-0.7-02 throws ApiError with status, code, message and details for a standard error body', async () => {
    mockFetch(
      Response.json({ error: { code: 'LAST_ADMIN', message: 'Nope', details: { a: 1 } } }, { status: 409 }),
    );
    const err = await api.get('/x').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 409, code: 'LAST_ADMIN', message: 'Nope', details: { a: 1 } });
  });

  it('TC-0.7-03 throws ApiError code UNKNOWN for a non-JSON error body (e.g. a 502 HTML page)', async () => {
    mockFetch(new Response('<html>Bad gateway</html>', { status: 502, statusText: 'Bad Gateway' }));
    const err = await api.get('/x').catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err).toMatchObject({ status: 502, code: 'UNKNOWN' });
  });

  it('reads Retry-After seconds on a 429', async () => {
    mockFetch(
      Response.json(
        { error: { code: 'TOO_MANY_ATTEMPTS', message: 'Slow down', details: {} } },
        { status: 429, headers: { 'Retry-After': '600' } },
      ),
    );
    const err = await api.post('/auth/login', {}).catch((e: unknown) => e);
    expect(err).toMatchObject({ status: 429, retryAfterSeconds: 600 });
  });

  it('wraps a network failure in ApiError NETWORK_ERROR', async () => {
    mockFetch(new TypeError('Failed to fetch'));
    const err = await api.get('/x').catch((e: unknown) => e);
    expect(err).toMatchObject({ status: 0, code: 'NETWORK_ERROR' });
  });

  it('calls the unauthorized handler on 401 and still throws', async () => {
    const handler = vi.fn();
    setUnauthorizedHandler(handler);
    mockFetch(
      Response.json({ error: { code: 'UNAUTHENTICATED', message: 'No', details: {} } }, { status: 401 }),
    );
    await expect(api.get('/auth/me')).rejects.toMatchObject({ status: 401 });
    expect(handler).toHaveBeenCalledWith({ path: '/auth/me' });
    setUnauthorizedHandler(undefined);
  });
});
