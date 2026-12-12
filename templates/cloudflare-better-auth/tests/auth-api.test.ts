// @vitest-environment node
import { randomBytes } from 'node:crypto';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createAuth, jsonResponse } from '../functions/_lib/auth.ts';
import type { AuthUser, Env, PagesContext, PagesFunction } from '../functions/_lib/types.ts';
import { onRequest as middleware } from '../functions/api/_middleware.ts';
import { onRequestGet as adminStatus } from '../functions/api/admin/status.ts';
import { onRequest as authRoute } from '../functions/api/auth/[[route]].ts';
import { onRequestGet as meEndpoint } from '../functions/api/me.ts';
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

  it('refuses to start Better Auth without BETTER_AUTH_SECRET (SEC-6)', () => {
    expect(() => createAuth({ DB: db, BETTER_AUTH_SECRET: '' }, new Request(`${ORIGIN}/api/me`))).toThrow(
      /BETTER_AUTH_SECRET/,
    );
  });
});

describe('the limit on failed sign-ins', () => {
  const HOME = '198.51.100.50';
  const ELSEWHERE = '198.51.100.51';
  const MINUTE = 60 * 1000;
  const ADMIN = { email: SAMPLE_ACCOUNTS.admin.email, password: SAMPLE_ACCOUNTS.admin.password };
  const READER = { email: SAMPLE_ACCOUNTS.reader.email, password: SAMPLE_ACCOUNTS.reader.password };
  const WRONG = { email: ADMIN.email, password: 'wrong-password' };
  const [NOBODY, ANOTHER, ...GUESSES] = samplePeople(32).map((p) => p.email);
  let db: SqliteD1Database;
  let env: Env;

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-12T10:00:00.000Z'));
    db = createTestDb({ seed: true });
    env = { DB: db, BETTER_AUTH_SECRET: TEST_SECRET };
  });

  afterEach(() => {
    vi.useRealTimers();
    db.close();
  });

  function signIn(body: unknown, address = HOME, on: Env = env): Promise<Response> {
    return callApi(on, '/api/auth/sign-in/email', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', 'cf-connecting-ip': address },
      body: JSON.stringify(body),
    });
  }

  async function attempt(body: unknown, address = HOME) {
    const res = await signIn(body, address);
    const payload = (await res.json()) as { message?: string; code?: string };
    const retry = res.headers.get('X-Retry-After');
    return { status: res.status, message: payload.message, code: payload.code, retryAfter: retry ? Number(retry) : undefined };
  }

  async function failFiveTimes(email: string, address = HOME): Promise<void> {
    for (let i = 0; i < 5; i += 1) expect((await attempt({ email, password: 'wrong-password' }, address)).status).toBe(401);
  }

  async function rows() {
    return (await db.prepare('SELECT address, email, failures FROM sign_in_attempts ORDER BY email').all()).results;
  }

  it('makes the sixth attempt wait and says how long is left, even to the right password', async () => {
    await failFiveTimes(ADMIN.email);
    vi.setSystemTime(Date.now() + 14 * MINUTE);
    const sixth = await attempt(ADMIN);
    expect(sixth).toMatchObject({ status: 429, code: 'TOO_MANY_FAILED_SIGN_INS', retryAfter: 60 });
    vi.setSystemTime(Date.now() + MINUTE + 1000);
    expect((await attempt(ADMIN)).status).toBe(200);
  });

  it('never counts a successful sign-in, however many come from one address', async () => {
    for (let i = 0; i < 25; i += 1) expect((await attempt(ADMIN)).status).toBe(200);
    expect(await rows()).toEqual([{ address: HOME, email: '', failures: 0 }]);
    for (let i = 0; i < 4; i += 1) expect((await attempt(WRONG)).status).toBe(401);
    expect((await attempt(ADMIN)).status).toBe(200);
  });

  it('does not let one account\'s failures lock out another account of the same address', async () => {
    await failFiveTimes(ADMIN.email);
    for (let i = 0; i < 30; i += 1) expect((await attempt(WRONG)).status).toBe(429);
    expect((await attempt(READER)).status).toBe(200);
  });

  it('counts the same account whatever the capitals of its email', async () => {
    await failFiveTimes(ADMIN.email.toUpperCase());
    expect((await attempt(ADMIN)).status).toBe(429);
  });

  it('lets the same account sign in from another address while the first one waits', async () => {
    await failFiveTimes(ADMIN.email);
    expect((await attempt(ADMIN, ELSEWHERE)).status).toBe(200);
  });

  it('treats every address of one IPv6 /64 network as one', async () => {
    await failFiveTimes(ADMIN.email, '2001:db8:1:2::1');
    expect((await attempt(ADMIN, '2001:db8:1:2:ffff::9')).status).toBe(429);
  });

  it('makes an address wait for any account after 20 failures, so many accounts cannot be tried from it', async () => {
    for (let i = 0; i < 20; i += 1) expect((await attempt({ email: GUESSES[i], password: 'x' })).status).toBe(401);
    expect(await attempt({ email: ANOTHER, password: 'x' })).toMatchObject({ status: 429, retryAfter: 15 * 60 });
    expect((await attempt(READER)).status).toBe(429);
    expect((await attempt(READER, ELSEWHERE)).status).toBe(200);
  });

  it('does not let a success reset the count of the address', async () => {
    for (let i = 0; i < 19; i += 1) await attempt({ email: GUESSES[i], password: 'x' });
    expect((await attempt(READER)).status).toBe(200);
    expect((await attempt({ email: ANOTHER, password: 'x' })).status).toBe(401);
    expect((await attempt(READER)).status).toBe(429);
  });

  it('gives an unknown account the same answer, so the wait does not tell which accounts exist', async () => {
    await failFiveTimes(ADMIN.email);
    await failFiveTimes(NOBODY);
    const known = await attempt(WRONG);
    expect(known.status).toBe(429);
    expect(await attempt({ email: NOBODY, password: 'x' })).toEqual(known);
  });

  it('counts only failed passwords: a request refused before the password is checked leaves no count', async () => {
    for (let i = 0; i < 6; i += 1) expect((await attempt({ email: 'not-an-email', password: 'x' })).status).toBe(400);
    for (let i = 0; i < 6; i += 1) expect((await attempt({ email: ADMIN.email })).status).toBe(400);
    expect((await attempt({ email: `${'a'.repeat(250)}@example.com`, password: 'x' })).status).toBe(400);
    expect((await rows()).filter((r) => (r as { failures: number }).failures > 0)).toEqual([]);
  });

  // A D1 that lets other requests run between one statement and the next, as the real one does.
  function interleaving(inner: SqliteD1Database): SqliteD1Database {
    const yielding = <T extends object>(statement: T): T =>
      new Proxy(statement, {
        get(target, key, receiver) {
          const value = Reflect.get(target, key, receiver);
          if (key === 'bind') return (...a: unknown[]) => yielding((value as (...x: unknown[]) => T).apply(target, a));
          if (key === 'first' || key === 'run' || key === 'all' || key === 'raw')
            return async (...a: unknown[]) => {
              await new Promise((r) => setImmediate(r));
              return (value as (...x: unknown[]) => unknown).apply(target, a);
            };
          return value;
        },
      });
    return new Proxy(inner, {
      get(target, key, receiver) {
        const value = Reflect.get(target, key, receiver);
        if (key === 'prepare') return (q: string) => yielding(target.prepare(q));
        return typeof value === 'function' ? value.bind(target) : value;
      },
    });
  }

  it('checks only 5 of many parallel passwords for one account, and they do not fill the address count', async () => {
    const racing = { ...env, DB: interleaving(db) };
    const answers = await Promise.all(
      Array.from({ length: 40 }, (_, i) => signIn({ email: ADMIN.email, password: `guess-${i}` }, HOME, racing)),
    );
    expect(answers.filter((a) => a.status === 401)).toHaveLength(5);
    expect(answers.filter((a) => a.status === 429)).toHaveLength(35);
    expect((await attempt(READER)).status).toBe(200);
  });

  it('refuses even the right password when it arrives after 5 parallel wrong ones', async () => {
    const racing = { ...env, DB: interleaving(db) };
    const answers = await Promise.all(
      [...Array.from({ length: 5 }, () => WRONG), ADMIN].map((body) => signIn(body, HOME, racing)),
    );
    expect(answers.map((a) => a.status).filter((s) => s === 200)).toEqual([]);
  });

  it('checks only 20 of many parallel passwords from one address with different accounts', async () => {
    const racing = { ...env, DB: interleaving(db) };
    const answers = await Promise.all(
      GUESSES.slice(0, 30).map((email) => signIn({ email, password: 'x' }, HOME, racing)),
    );
    expect(answers.filter((a) => a.status === 401)).toHaveLength(20);
    expect(answers.filter((a) => a.status === 429)).toHaveLength(10);
  });
});
