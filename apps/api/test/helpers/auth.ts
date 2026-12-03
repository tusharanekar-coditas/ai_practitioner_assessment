import type { Express } from 'express';
import request from 'supertest';
import type { Response } from 'supertest';

export type TestAgent = ReturnType<typeof request.agent>;

export const API = '/api/v1';

/** Logs in through the real endpoint and returns a Supertest agent that keeps the session cookie. */
export async function loginAs(app: Express, user: { email: string; password: string }): Promise<TestAgent> {
  const agent = request.agent(app);
  const res = await agent.post(`${API}/auth/login`).send({ email: user.email, password: user.password });
  if (res.status !== 200) {
    throw new Error(`loginAs(${user.email}) failed: ${res.status} ${JSON.stringify(res.body)}`);
  }
  return agent;
}

/** The `im.sid=...` pair from a response's `Set-Cookie` header, ready for a `Cookie` request header. */
export function sessionCookieOf(res: Response): string {
  const header = res.headers['set-cookie'] as unknown as string[] | undefined;
  const cookie = header?.find((c) => c.startsWith('im.sid='));
  if (!cookie) throw new Error('No im.sid cookie in response');
  return cookie.split(';')[0]!;
}

/** The raw session ID (without the `s:` prefix and signature) from a response's session cookie. */
export function sessionIdOf(res: Response): string {
  const value = decodeURIComponent(sessionCookieOf(res).slice('im.sid='.length));
  return value.slice(2, value.lastIndexOf('.'));
}
