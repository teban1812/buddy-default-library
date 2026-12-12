// @vitest-environment node
import { randomBytes } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAuth, jsonResponse } from '../functions/_lib/auth.ts';
import type { AuthUser, Env, PagesContext, PagesFunction } from '../functions/_lib/types.ts';
import { onRequest as middleware } from '../functions/api/_middleware.ts';
import { onRequestGet as adminStatus } from '../functions/api/admin/status.ts';
import { onRequest as authRoute } from '../functions/api/auth/[[route]].ts';
import { onRequestGet as meEndpoint } from '../functions/api/me.ts';
import { SignInLocked, signInWithEmail } from '../src/lib/auth.ts';
import { createTestDb, type SqliteD1Database } from './helpers/d1-sqlite.ts';
import { SAMPLE_ACCOUNTS, samplePeople } from './helpers/test-data.ts';

const ORIGIN = 'http://localhost:8788';
const TEST_SECRET = randomBytes(32).toString('hex');

function cookieHeader(response: Response): string {
  const raw = response.headers.get('set-cookie');
  if (!raw) return '';
  return raw.split(';')[0];
}

function makeContext(
  env: Env,
  request: Request,
  next: () => Promise<Response> = async () => jsonResponse({ ok: true }),
): PagesContext<{ user?: AuthUser }> {
  return { request, env, params: {}, data: {}, next };
}

async function callApi(
  env: Env,
  path: string,
  init: RequestInit = {},
  handler?: PagesFunction<{ user?: AuthUser }>,
): Promise<Response> {
  const headers = new Headers(init.headers);
  if (!headers.has('cf-connecting-ip')) headers.set('cf-connecting-ip', '198.51.100.10');
  const request = new Request(`${ORIGIN}${path}`, { ...init, headers });
  const ctx = makeContext(env, request, async () => {
    if (path.startsWith('/api/auth/')) return authRoute(ctx);
    if (handler) return handler(ctx);
    return jsonResponse({ ok: true, user: ctx.data.user });
  });
  return middleware(ctx);
}

describe('Better Auth sign-in, sessions, roles and middleware', () => {
  let db: SqliteD1Database;
  let env: Env;

  beforeEach(() => {
    db = createTestDb({ seed: true });
    env = { DB: db, BETTER_AUTH_SECRET: TEST_SECRET };
  });

  afterEach(() => {
    db.close();
  });

  it('signs up a new account as readonly even if role=admin is sent, then reads /api/me and signs out', async () => {
    const [person] = samplePeople(1);
    const signUp = await callApi(env, '/api/auth/sign-up/email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: person.name,
        email: person.email,
        password: 'new-account-2026',
        role: 'admin',
      }),
    });

    expect(signUp.status).toBe(200);
    const setCookie = signUp.headers.get('set-cookie') ?? '';
    expect(setCookie).toMatch(/HttpOnly/i);
    expect(setCookie).toMatch(/SameSite=Lax/i);

    const signUpBody = (await signUp.json()) as { user: AuthUser };
    expect(signUpBody.user.email).toBe(person.email);
    expect(signUpBody.user.role).toBe('readonly');

    const cookie = cookieHeader(signUp);
    const me = await callApi(env, '/api/me', { headers: { cookie } }, meEndpoint);
    expect(me.status).toBe(200);
    const meBody = (await me.json()) as { user: AuthUser };
    expect(meBody.user).toMatchObject({ email: person.email, name: person.name, role: 'readonly' });

    const signOut = await callApi(env, '/api/auth/sign-out', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', cookie },
      body: JSON.stringify({}),
    });
    expect(signOut.status).toBe(200);

    const meAfterSignOut = await callApi(env, '/api/me', { headers: { cookie } }, meEndpoint);
    expect(meAfterSignOut.status).toBe(401);
  });

  it('signs in with the seeded admin and readonly accounts and rejects a wrong password', async () => {
    const bad = await callApi(env, '/api/auth/sign-in/email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: SAMPLE_ACCOUNTS.admin.email, password: 'wrong-password' }),
    });
    expect(bad.status).toBe(401);

    const adminLogin = await callApi(env, '/api/auth/sign-in/email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        email: SAMPLE_ACCOUNTS.admin.email,
        password: SAMPLE_ACCOUNTS.admin.password,
      }),
    });
    expect(adminLogin.status).toBe(200);
    const adminBody = (await adminLogin.json()) as { user: AuthUser };
    expect(adminBody.user.role).toBe('admin');

    const readerLogin = await callApi(env, '/api/auth/sign-in/email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.11' },
      body: JSON.stringify({
        email: SAMPLE_ACCOUNTS.reader.email,
        password: SAMPLE_ACCOUNTS.reader.password,
      }),
    });
    expect(readerLogin.status).toBe(200);
    const readerBody = (await readerLogin.json()) as { user: AuthUser };
    expect(readerBody.user.role).toBe('readonly');
  });

  it('refuses unauthenticated requests to every endpoint outside /api/auth/*', async () => {
    expect((await callApi(env, '/api/me', {}, meEndpoint)).status).toBe(401);
    expect((await callApi(env, '/api/admin/status', {}, adminStatus)).status).toBe(401);
    expect((await callApi(env, '/api/items', { method: 'POST' })).status).toBe(401);
  });

  it('enforces the two roles: readonly gets 403 on mutations and /api/admin/*, admin gets 200', async () => {
    const readerLogin = await callApi(env, '/api/auth/sign-in/email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.20' },
      body: JSON.stringify({
        email: SAMPLE_ACCOUNTS.reader.email,
        password: SAMPLE_ACCOUNTS.reader.password,
      }),
    });
    const readerCookie = cookieHeader(readerLogin);

    expect((await callApi(env, '/api/me', { headers: { cookie: readerCookie } }, meEndpoint)).status).toBe(200);
    expect((await callApi(env, '/api/items', { method: 'POST', headers: { cookie: readerCookie } })).status).toBe(403);
    expect((await callApi(env, '/api/admin/status', { headers: { cookie: readerCookie } }, adminStatus)).status).toBe(
      403,
    );

    const adminLogin = await callApi(env, '/api/auth/sign-in/email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.21' },
      body: JSON.stringify({
        email: SAMPLE_ACCOUNTS.admin.email,
        password: SAMPLE_ACCOUNTS.admin.password,
      }),
    });
    const adminCookie = cookieHeader(adminLogin);

    expect((await callApi(env, '/api/items', { method: 'POST', headers: { cookie: adminCookie } })).status).toBe(200);
    const statusRes = await callApi(env, '/api/admin/status', { headers: { cookie: adminCookie } }, adminStatus);
    expect(statusRes.status).toBe(200);
    expect(await statusRes.json()).toEqual({ ok: true, role: 'admin' });
  });

  it('rate-limits /api/auth/sign-in/email after 5 requests from one IP while allowing another IP (SEC-7)', async () => {
    for (let i = 0; i < 5; i += 1) {
      const attempt = await callApi(env, '/api/auth/sign-in/email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.50' },
        body: JSON.stringify({ email: SAMPLE_ACCOUNTS.admin.email, password: 'wrong-password' }),
      });
      expect(attempt.status).toBe(401);
    }

    const sixth = await callApi(env, '/api/auth/sign-in/email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.50' },
      body: JSON.stringify({
        email: SAMPLE_ACCOUNTS.admin.email,
        password: SAMPLE_ACCOUNTS.admin.password,
      }),
    });
    expect(sixth.status).toBe(429);

    const otherIp = await callApi(env, '/api/auth/sign-in/email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.51' },
      body: JSON.stringify({
        email: SAMPLE_ACCOUNTS.admin.email,
        password: SAMPLE_ACCOUNTS.admin.password,
      }),
    });
    expect(otherIp.status).toBe(200);
  });

  it('counts successful sign-ins too, for every email of the address, and says how long is left', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    const signIn = (body: { email: string; password: string }) =>
      callApi(env, '/api/auth/sign-in/email', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': '198.51.100.60' },
        body: JSON.stringify(body),
      });
    const admin = { email: SAMPLE_ACCOUNTS.admin.email, password: SAMPLE_ACCOUNTS.admin.password };
    const reader = { email: SAMPLE_ACCOUNTS.reader.email, password: SAMPLE_ACCOUNTS.reader.password };
    try {
      for (let i = 0; i < 5; i += 1) expect((await signIn(admin)).status).toBe(200);

      vi.setSystemTime(Date.now() + 60_000);
      const refused = await signIn(reader);
      expect(refused.status).toBe(429);
      const seconds = Number(refused.headers.get('X-Retry-After'));
      expect(seconds).toBeGreaterThan(830);
      expect(seconds).toBeLessThanOrEqual(840);

      vi.setSystemTime(Date.now() + seconds * 1000);
      expect((await signIn(reader)).status).toBe(200);
    } finally {
      vi.useRealTimers();
    }
  });

  it("gives the sign-in screen's call the seconds the real limiter says are left", async () => {
    vi.stubGlobal('fetch', (path: string, init: RequestInit) => callApi(env, path, init));
    try {
      for (let i = 0; i < 5; i += 1) {
        await expect(signInWithEmail(SAMPLE_ACCOUNTS.admin.email, 'wrong-password')).rejects.not.toBeInstanceOf(
          SignInLocked,
        );
      }
      const refused = await signInWithEmail(SAMPLE_ACCOUNTS.admin.email, 'wrong-password').catch((e: unknown) => e);
      expect(refused).toBeInstanceOf(SignInLocked);
      expect((refused as SignInLocked).retryAfter).toBeGreaterThan(890);
      expect((refused as SignInLocked).retryAfter).toBeLessThanOrEqual(900);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('refuses to start Better Auth without BETTER_AUTH_SECRET (SEC-6)', () => {
    expect(() => createAuth({ DB: db, BETTER_AUTH_SECRET: '' }, new Request(`${ORIGIN}/api/me`))).toThrow(
      /BETTER_AUTH_SECRET/,
    );
  });
});
