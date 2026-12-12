// @vitest-environment node
// The pattern every endpoint follows: the Function is called directly with a request and a D1 over node:sqlite.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { onRequest as apiMiddleware } from '../functions/api/_middleware.ts';
import { onRequestPost as loginPost } from '../functions/api/auth/login.ts';
import { onRequestPost as logoutPost } from '../functions/api/auth/logout.ts';
import { onRequestGet as meGet } from '../functions/api/auth/me.ts';
import type { AuthUser, PagesContext } from '../functions/_lib/types.ts';
import { createTestDb, type SqliteD1Database } from './helpers/d1-sqlite.ts';
import { SAMPLE_ACCOUNTS, samplePeople } from './helpers/test-data.ts';

// The seed's sample accounts (seeds/seed.sql, docs/base-application.md), and invented people with no account,
// the same on every run (tests/helpers/test-data.ts).
const ADMIN = { email: SAMPLE_ACCOUNTS.admin.email, password: SAMPLE_ACCOUNTS.admin.password };
const READER = { email: SAMPLE_ACCOUNTS.reader.email, password: SAMPLE_ACCOUNTS.reader.password };
const [NOBODY, ANOTHER, ...GUESSES] = samplePeople(22).map((p) => p.email);

function context(db: SqliteD1Database, request: Request): PagesContext<{ user?: AuthUser }> {
  return {
    request,
    env: { DB: db },
    params: {},
    data: {},
    next: async () => new Response(JSON.stringify({ ok: true }), { status: 200 }),
  };
}

// Cloudflare puts the network address the request came from in CF-Connecting-IP; without it (a local test),
// the sign-in counts the request under one fixed address.
function loginRequest(body: unknown, origin = 'http://localhost', address?: string): Request {
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (address) headers['CF-Connecting-IP'] = address;
  return new Request(`${origin}/api/auth/login`, { method: 'POST', headers, body: JSON.stringify(body) });
}

function cookiePair(setCookie: string | null): string {
  return (setCookie ?? '').split(';')[0] ?? '';
}

describe('sign-in and the session', () => {
  let db: SqliteD1Database;
  beforeEach(() => {
    db = createTestDb({ seed: true });
  });
  afterEach(() => db.close());

  it('refuses an empty sign-in with 400', async () => {
    const res = await loginPost(context(db, loginRequest({ email: '', password: '' })));
    expect(res.status).toBe(400);
  });

  it('refuses a JSON body that is not an object with 400, not 500', async () => {
    for (const body of [null, [], 'x', 5]) {
      expect((await loginPost(context(db, loginRequest(body)))).status).toBe(400);
    }
  });

  it('refuses an email longer than an address can be, or a huge password, with 400, and keeps no count of it', async () => {
    const long = `${'a'.repeat(250)}@example.com`;
    expect((await loginPost(context(db, loginRequest({ email: long, password: 'x' })))).status).toBe(400);
    expect((await loginPost(context(db, loginRequest({ email: ADMIN.email, password: 'x'.repeat(5000) })))).status).toBe(400);
    const rows = await db.prepare('SELECT count(*) AS n FROM sign_in_attempts').first<{ n: number }>();
    expect(rows?.n).toBe(0);
  });

  it('says what is wrong when the email is too long, and keeps the generic message for a missing one', async () => {
    const long = await loginPost(context(db, loginRequest({ email: `${'a'.repeat(250)}@example.com`, password: 'x' })));
    expect(((await long.json()) as { error: string }).error).toBe('The email is too long: use at most 254 characters.');
    const empty = await loginPost(context(db, loginRequest({ email: '', password: '' })));
    expect(((await empty.json()) as { error: string }).error).toBe('Enter your email and your password.');
  });

  it('refuses a body that is not JSON with 400', async () => {
    const req = new Request('http://localhost/api/auth/login', { method: 'POST', body: 'not json' });
    expect((await loginPost(context(db, req))).status).toBe(400);
  });

  it('refuses a wrong password and an unknown email with the same 401', async () => {
    const wrong = await loginPost(context(db, loginRequest({ email: ADMIN.email, password: 'not-the-password' })));
    const unknown = await loginPost(context(db, loginRequest({ email: NOBODY, password: 'x' })));
    expect(wrong.status).toBe(401);
    expect(unknown.status).toBe(401);
    expect(await wrong.json()).toEqual(await unknown.json());
  });

  it('signs in with an HttpOnly cookie, knows the user, and forgets the session on sign-out', async () => {
    const login = await loginPost(context(db, loginRequest(ADMIN, 'https://app.example.com')));
    expect(login.status).toBe(200);
    const setCookie = login.headers.get('Set-Cookie');
    expect(setCookie).toContain('buddy-app-session=');
    expect(setCookie).toContain('HttpOnly');
    expect(setCookie).toContain('SameSite=Lax');
    expect(setCookie).toContain('Secure');
    expect(((await login.json()) as { user: AuthUser }).user.role).toBe('admin');

    const cookie = cookiePair(setCookie);
    const meRequest = new Request('https://app.example.com/api/auth/me', { headers: { Cookie: cookie } });
    const me = await meGet(context(db, meRequest));
    expect(me.status).toBe(200);
    expect(((await me.json()) as { user: AuthUser }).user.email).toBe(ADMIN.email);

    const logout = await logoutPost(
      context(db, new Request('https://app.example.com/api/auth/logout', { method: 'POST', headers: { Cookie: cookie } })),
    );
    expect(logout.headers.get('Set-Cookie')).toContain('Max-Age=0');
    expect((await meGet(context(db, meRequest))).status).toBe(401);
  });

  it('keeps only the hash of the session token in D1', async () => {
    const login = await loginPost(context(db, loginRequest(ADMIN)));
    const token = cookiePair(login.headers.get('Set-Cookie')).split('=')[1];
    const row = await db.prepare('SELECT token_hash FROM sessions').first<{ token_hash: string }>();
    expect(row?.token_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(row?.token_hash).not.toBe(token);
  });

  it('does not accept an expired session', async () => {
    const login = await loginPost(context(db, loginRequest(ADMIN)));
    await db.prepare("UPDATE sessions SET expires_at = '2000-01-01T00:00:00.000Z'").run();
    const meRequest = new Request('http://localhost/api/auth/me', {
      headers: { Cookie: cookiePair(login.headers.get('Set-Cookie')) },
    });
    expect((await meGet(context(db, meRequest))).status).toBe(401);
  });
});

// R307, R309, R310: 5 failed sign-ins for the same email from the same network address within 15 minutes make
// that email wait 15 minutes from that address; 20 failures from one address, whatever the email, make that
// address wait 15 minutes.
describe('the limit on failed sign-ins', () => {
  const MINUTE = 60 * 1000;
  const HOME = '198.51.100.7';
  const ELSEWHERE = '203.0.113.20';
  const WRONG = { email: ADMIN.email, password: 'not-the-password' };
  let db: SqliteD1Database;
  beforeEach(() => {
    db = createTestDb({ seed: true });
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-11-26T10:00:00.000Z'));
  });
  afterEach(() => {
    vi.useRealTimers();
    db.close();
  });

  async function attempt(
    body: { email: string; password: string },
    address = HOME,
  ): Promise<{ status: number; error?: string; retryAfter?: number }> {
    const res = await loginPost(context(db, loginRequest(body, 'http://localhost', address)));
    const payload = (await res.json()) as { error?: string; retryAfter?: number };
    // The header and the body say the same number of seconds.
    expect(res.headers.get('Retry-After')).toBe(payload.retryAfter === undefined ? null : String(payload.retryAfter));
    return { status: res.status, error: payload.error, retryAfter: payload.retryAfter };
  }

  async function failFiveTimes(email: string, address = HOME): Promise<void> {
    for (let i = 0; i < 5; i += 1) {
      const res = await attempt({ email, password: 'not-the-password' }, address);
      expect(res.status).toBe(401);
    }
  }

  it('makes the sixth attempt within 15 minutes wait', async () => {
    await failFiveTimes(ADMIN.email);
    vi.setSystemTime(new Date('2026-11-26T10:14:00.000Z'));
    const sixth = await attempt(WRONG);
    expect(sixth.status).toBe(429);
    expect(sixth.error).toMatch(/too many failed sign-ins/i);
    // The lockout ends 15 minutes after the fifth failure, so one minute is left.
    expect(sixth.retryAfter).toBe(60);
  });

  it('never counts a successful sign-in, however many come from one address', async () => {
    for (let i = 0; i < 25; i += 1) expect((await attempt(ADMIN)).status).toBe(200);
    for (let i = 0; i < 4; i += 1) expect((await attempt(WRONG)).status).toBe(401);
    expect((await attempt(ADMIN)).status).toBe(200);
  });

  it('does not let one account\'s failures lock out another account of the same address', async () => {
    await failFiveTimes(ADMIN.email);
    for (let i = 0; i < 30; i += 1) expect((await attempt(WRONG)).status).toBe(429);
    expect((await attempt(READER)).status).toBe(200);
  });

  it('refuses even the right password while the email waits at that address', async () => {
    await failFiveTimes(ADMIN.email);
    const right = await attempt(ADMIN);
    expect(right.status).toBe(429);
    expect(await db.prepare('SELECT COUNT(*) AS total FROM sessions').first<{ total: number }>()).toEqual({ total: 0 });
  });

  it('lets the same email sign in from another address while the first one waits', async () => {
    await failFiveTimes(ADMIN.email, HOME);
    expect((await attempt(ADMIN, HOME)).status).toBe(429);
    expect((await attempt(ADMIN, ELSEWHERE)).status).toBe(200);
  });

  it('makes an address wait for any email after 20 failures within 15 minutes, with different emails', async () => {
    for (let i = 0; i < 20; i += 1) {
      expect((await attempt({ email: GUESSES[i], password: 'x' }, HOME)).status).toBe(401);
    }
    const fresh = await attempt({ email: ANOTHER, password: 'x' }, HOME);
    expect(fresh.status).toBe(429);
    expect(fresh.retryAfter).toBe(15 * 60);
    expect((await attempt(READER, HOME)).status).toBe(429);
    // Another address is not touched by the cap.
    expect((await attempt(READER, ELSEWHERE)).status).toBe(200);
  });

  it('does not make an address wait after 19 failures with different emails', async () => {
    for (let i = 0; i < 19; i += 1) await attempt({ email: GUESSES[i], password: 'x' }, HOME);
    expect((await attempt(READER, HOME)).status).toBe(200);
  });

  it('lets the address sign in again once its wait ends', async () => {
    for (let i = 0; i < 20; i += 1) await attempt({ email: GUESSES[i], password: 'x' }, HOME);
    vi.setSystemTime(Date.now() + 14 * MINUTE);
    expect((await attempt(READER, HOME)).status).toBe(429);
    vi.setSystemTime(Date.now() + 1 * MINUTE + 1000);
    expect((await attempt(READER, HOME)).status).toBe(200);
  });

  it('accepts the right password once the wait ends, and clears the count', async () => {
    await failFiveTimes(ADMIN.email);
    vi.setSystemTime(Date.now() + 15 * MINUTE + 1000);
    expect((await attempt(ADMIN)).status).toBe(200);
    // The count starts again from zero: four more failures do not make it wait.
    for (let i = 0; i < 4; i += 1) expect((await attempt(WRONG)).status).toBe(401);
    expect((await attempt(ADMIN)).status).toBe(200);
  });

  it('gives an unknown account the same answer, so the wait does not tell which accounts exist', async () => {
    await failFiveTimes(ADMIN.email);
    await failFiveTimes(NOBODY);
    const known = await attempt(WRONG);
    const unknown = await attempt({ email: NOBODY, password: 'x' });
    expect(unknown).toEqual(known);
    expect(unknown.status).toBe(429);
  });

  it('counts only failures within 15 minutes, and only for that email', async () => {
    for (let i = 0; i < 4; i += 1) await attempt(WRONG);
    vi.setSystemTime(Date.now() + 16 * MINUTE);
    expect((await attempt(WRONG)).status).toBe(401);
    expect((await attempt(READER)).status).toBe(200);
    expect((await attempt(ADMIN)).status).toBe(200);
  });

  it('counts a request without a network address under one fixed address', async () => {
    for (let i = 0; i < 5; i += 1) {
      const res = await loginPost(context(db, loginRequest(WRONG)));
      expect(res.status).toBe(401);
    }
    expect((await loginPost(context(db, loginRequest(ADMIN)))).status).toBe(429);
  });

  // A D1 that lets other requests run between one statement and the next, as the real one does: a count made of a read and a
  // later write loses updates here, one statement does not.
  function interleaving(inner: SqliteD1Database): SqliteD1Database {
    const yielding = <T extends object>(statement: T): T =>
      new Proxy(statement, {
        get(target, key, receiver) {
          const value = Reflect.get(target, key, receiver);
          if (key === 'bind') return (...a: unknown[]) => yielding((value as (...x: unknown[]) => T).apply(target, a));
          if (key === 'first' || key === 'run' || key === 'all')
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

  it('limits parallel wrong passwords for one email: 5 are answered 401 and the rest wait', async () => {
    const racing = interleaving(db);
    const answers = await Promise.all(
      Array.from({ length: 40 }, (_, i) =>
        loginPost(context(racing, loginRequest({ email: ADMIN.email, password: `guess-${i}` }, 'http://localhost', HOME))),
      ),
    );
    const statuses = answers.map((a) => a.status);
    expect(statuses.filter((s) => s === 401)).toHaveLength(5);
    expect(statuses.filter((s) => s === 429)).toHaveLength(35);
    for (const refused of answers.filter((a) => a.status === 429)) {
      expect(Number(refused.headers.get('Retry-After'))).toBeGreaterThan(0);
    }
    const row = await db
      .prepare('SELECT failures FROM sign_in_attempts WHERE address = ? AND email = ?')
      .bind(HOME, ADMIN.email)
      .first<{ failures: number }>();
    expect(row?.failures).toBe(40);
  });

  it('limits parallel wrong passwords from one address with different emails: 20 are answered 401 and the rest wait', async () => {
    const racing = interleaving(db);
    const emails = samplePeople(30).map((p) => p.email);
    const answers = await Promise.all(
      emails.map((email) => loginPost(context(racing, loginRequest({ email, password: 'x' }, 'http://localhost', HOME)))),
    );
    const statuses = answers.map((a) => a.status);
    expect(statuses.filter((s) => s === 401)).toHaveLength(20);
    expect(statuses.filter((s) => s === 429)).toHaveLength(10);
  });

  it('keeps the attempts in D1, per email and address', async () => {
    await attempt(WRONG);
    const row = await db
      .prepare('SELECT failures FROM sign_in_attempts WHERE address = ? AND email = ?')
      .bind(HOME, ADMIN.email)
      .first<{ failures: number }>();
    expect(row?.failures).toBe(1);
  });
});

// R310: an email with no account does the same password work as a wrong password, so the time does not tell.
describe('the time of a refused sign-in', () => {
  let db: SqliteD1Database;
  beforeEach(() => {
    db = createTestDb({ seed: true });
  });
  afterEach(() => {
    vi.restoreAllMocks();
    db.close();
  });

  async function pbkdf2Work(body: { email: string; password: string }): Promise<unknown[]> {
    const derive = vi.spyOn(crypto.subtle, 'deriveBits');
    const res = await loginPost(context(db, loginRequest(body)));
    expect(res.status).toBe(401);
    const calls = derive.mock.calls.map(([params, , bits]) => {
      const { name, iterations, hash } = params as Pbkdf2Params;
      return { name, iterations, hash, bits };
    });
    derive.mockRestore();
    return calls;
  }

  it('computes the same PBKDF2 hash for an unknown email as for a wrong password', async () => {
    const wrong = await pbkdf2Work({ email: ADMIN.email, password: 'not-the-password' });
    const unknown = await pbkdf2Work({ email: NOBODY, password: 'not-the-password' });
    expect(wrong).toEqual([{ name: 'PBKDF2', iterations: 100_000, hash: 'SHA-256', bits: 256 }]);
    expect(unknown).toEqual(wrong);
  });

  it('answers an unknown email in a time comparable to a wrong password', async () => {
    async function timed(body: { email: string; password: string }): Promise<number> {
      const runs: number[] = [];
      for (let i = 0; i < 3; i += 1) {
        const start = performance.now();
        await loginPost(context(db, loginRequest(body, 'http://localhost', `192.0.2.${i}`)));
        runs.push(performance.now() - start);
      }
      return runs.sort((a, b) => a - b)[1] ?? 0;
    }
    const wrong = await timed({ email: ADMIN.email, password: 'not-the-password' });
    const unknown = await timed({ email: NOBODY, password: 'not-the-password' });
    // A generous margin: without the same work, the unknown email answers many times faster.
    expect(unknown).toBeGreaterThan(wrong / 4);
    expect(unknown).toBeLessThan(wrong * 4);
  });
});

describe('the /api middleware', () => {
  let db: SqliteD1Database;
  beforeEach(() => {
    db = createTestDb({ seed: true });
  });
  afterEach(() => db.close());

  it('answers 401 to a request without a session', async () => {
    const res = await apiMiddleware(context(db, new Request('http://localhost/api/anything')));
    expect(res.status).toBe(401);
  });

  it('lets an administrator change data', async () => {
    const cookie = cookiePair((await loginPost(context(db, loginRequest(ADMIN)))).headers.get('Set-Cookie'));
    const req = new Request('http://localhost/api/anything', { method: 'POST', headers: { Cookie: cookie } });
    expect((await apiMiddleware(context(db, req))).status).toBe(200);
  });

  it('lets a read-only account read and answers 403 to each change it tries', async () => {
    const cookie = cookiePair((await loginPost(context(db, loginRequest(READER)))).headers.get('Set-Cookie'));
    const read = new Request('http://localhost/api/anything', { headers: { Cookie: cookie } });
    expect((await apiMiddleware(context(db, read))).status).toBe(200);
    for (const method of ['POST', 'PUT', 'PATCH', 'DELETE']) {
      const req = new Request('http://localhost/api/anything', { method, headers: { Cookie: cookie } });
      expect((await apiMiddleware(context(db, req))).status).toBe(403);
    }
  });
});
