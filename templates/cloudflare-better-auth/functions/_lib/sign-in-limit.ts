// The limit on failed sign-ins, a Better Auth plugin (its before and after hooks) counting in D1's
// sign_in_attempts table. Better Auth's own rate limiter counts every request per address and path, so it cannot
// leave successful sign-ins out nor tell accounts apart; it is turned off for /sign-in/email (auth.ts).
// - per account and network address: 5 failures within 15 minutes make that account wait 15 minutes from that
//   address, whatever password comes next;
// - per address, whatever the account: 20 failures within 15 minutes make that whole address wait 15 minutes, so
//   one source cannot try many accounts.
// Any typed email is counted, known or not, so the wait never tells which accounts exist.
//
// An attempt takes its place in both counts before the password is checked, so parallel guesses cannot all pass,
// and gives it back unless the password turns out wrong: what stays counted are the failures.
import type { BetterAuthPlugin, GenericEndpointContext } from 'better-auth';
import { APIError, createAuthMiddleware, getIP, isAPIError } from 'better-auth/api';
import type { D1Database } from './types.ts';

export const MAX_FAILURES = 5;
export const MAX_FAILURES_PER_ADDRESS = 20;
export const WINDOW_MS = 15 * 60 * 1000;
export const WAIT_MS = 15 * 60 * 1000;

const SIGN_IN_PATH = '/sign-in/email';
// The longest an email address can be (RFC 5321): a longer one is refused before it is kept as a count.
const MAX_EMAIL_LENGTH = 254;
// The row that counts the address as a whole has no email.
const ANY_EMAIL = '';
// Cloudflare sets CF-Connecting-IP on every request it serves; a request without it counts under this one.
const UNKNOWN_ADDRESS = 'unknown';

interface Attempt {
  address: string;
  email: string;
}

// Who is trying: the email as Better Auth looks it up, and the address as Better Auth reads it (an IPv6 address
// counts by its /64 network). Null when there is no email, which is refused without a password being checked.
function attemptOf(ctx: GenericEndpointContext): Attempt | null {
  const typed = (ctx.body as { email?: unknown } | undefined)?.email;
  const email = typeof typed === 'string' ? typed.trim().toLowerCase() : '';
  if (!email) return null;
  const address = getIP(ctx.request ?? ctx.headers ?? new Headers(), ctx.context.options) ?? UNKNOWN_ADDRESS;
  return { address, email };
}

// When the wait of this account at this address ends (its own, or the whole address's), or null when it may try.
async function lockedUntil(db: D1Database, { address, email }: Attempt): Promise<number | null> {
  const row = await db
    .prepare('SELECT max(locked_until) AS ends FROM sign_in_attempts WHERE address = ? AND email IN (?, ?)')
    .bind(address, email, ANY_EMAIL)
    .first<{ ends: string | null }>();
  const ends = row?.ends ? new Date(row.ends).getTime() : 0;
  return ends > Date.now() ? ends : null;
}

// One statement reads, counts and writes, so concurrent attempts cannot overwrite each other's count. It answers how
// many the row holds now, and the wait starts when that reaches the limit.
async function take(db: D1Database, address: string, email: string, limit: number, now: number): Promise<number> {
  const row = await db
    .prepare(
      `INSERT INTO sign_in_attempts (address, email, failures, first_failed_at, locked_until)
       VALUES (?1, ?2, 1, ?3, CASE WHEN 1 >= ?4 THEN ?5 ELSE NULL END)
       ON CONFLICT(address, email) DO UPDATE SET
         failures = CASE WHEN first_failed_at > ?6 THEN failures + 1 ELSE 1 END,
         first_failed_at = CASE WHEN first_failed_at > ?6 THEN first_failed_at ELSE ?3 END,
         locked_until = CASE WHEN (CASE WHEN first_failed_at > ?6 THEN failures + 1 ELSE 1 END) >= ?4 THEN ?5 ELSE NULL END
       RETURNING failures`,
    )
    .bind(address, email, new Date(now).toISOString(), limit, new Date(now + WAIT_MS).toISOString(), new Date(now - WINDOW_MS).toISOString())
    .first<{ failures: number }>();
  return row?.failures ?? 1;
}

// An attempt that was not a failure gives its place back; the wait it may have started ends with it.
async function giveBack(db: D1Database, address: string, email: string, limit: number): Promise<void> {
  await db
    .prepare(
      `UPDATE sign_in_attempts SET
         failures = max(failures - 1, 0),
         locked_until = CASE WHEN failures - 1 >= ?3 THEN locked_until ELSE NULL END
       WHERE address = ?1 AND email = ?2`,
    )
    .bind(address, email, limit)
    .run();
}

function mustWait(until: number): APIError {
  const seconds = String(Math.max(1, Math.ceil((until - Date.now()) / 1000)));
  return new APIError(
    'TOO_MANY_REQUESTS',
    { message: 'Too many failed sign-ins. Try again later.', code: 'TOO_MANY_FAILED_SIGN_INS' },
    { 'Retry-After': seconds, 'X-Retry-After': seconds },
  );
}

// Takes the attempt's place in both counts, or refuses it: while the wait lasts, and when attempts that are still
// running already fill a count.
async function admit(db: D1Database, attempt: Attempt): Promise<void> {
  const waiting = await lockedUntil(db, attempt);
  if (waiting) throw mustWait(waiting);
  const { address, email } = attempt;
  const now = Date.now();
  if ((await take(db, address, email, MAX_FAILURES, now)) > MAX_FAILURES) {
    await giveBack(db, address, email, MAX_FAILURES);
    throw mustWait((await lockedUntil(db, attempt)) ?? now + WAIT_MS);
  }
  if ((await take(db, address, ANY_EMAIL, MAX_FAILURES_PER_ADDRESS, now)) > MAX_FAILURES_PER_ADDRESS) {
    await giveBack(db, address, email, MAX_FAILURES);
    await giveBack(db, address, ANY_EMAIL, MAX_FAILURES_PER_ADDRESS);
    throw mustWait((await lockedUntil(db, attempt)) ?? now + WAIT_MS);
  }
}

// After the password was checked: a wrong one stays counted; a success clears its account's count at that address
// (the address's own count keeps its earlier failures); anything else refused the request without judging it.
async function settle(db: D1Database, { address, email }: Attempt, outcome: unknown): Promise<void> {
  if (isAPIError(outcome) && outcome.statusCode === 401) {
    // Forget the counts that no longer matter, so emails and addresses seen once do not pile up.
    const now = Date.now();
    await db
      .prepare('DELETE FROM sign_in_attempts WHERE first_failed_at < ? AND (locked_until IS NULL OR locked_until < ?)')
      .bind(new Date(now - Math.max(WINDOW_MS, WAIT_MS)).toISOString(), new Date(now).toISOString())
      .run();
    return;
  }
  if (isAPIError(outcome)) await giveBack(db, address, email, MAX_FAILURES);
  else await db.prepare('DELETE FROM sign_in_attempts WHERE address = ? AND email = ?').bind(address, email).run();
  await giveBack(db, address, ANY_EMAIL, MAX_FAILURES_PER_ADDRESS);
}

export function signInLimit(db: D1Database) {
  const matcher = (ctx: { path?: string }) => ctx.path === SIGN_IN_PATH;
  return {
    id: 'sign-in-limit',
    hooks: {
      before: [
        {
          matcher,
          handler: createAuthMiddleware(async (ctx) => {
            const attempt = attemptOf(ctx);
            if (!attempt) return;
            if (attempt.email.length > MAX_EMAIL_LENGTH) {
              throw new APIError('BAD_REQUEST', {
                message: `The email is too long: use at most ${MAX_EMAIL_LENGTH} characters.`,
                code: 'EMAIL_TOO_LONG',
              });
            }
            await admit(db, attempt);
          }),
        },
      ],
      after: [
        {
          matcher,
          handler: createAuthMiddleware(async (ctx) => {
            const attempt = attemptOf(ctx);
            if (attempt) await settle(db, attempt, ctx.context.returned);
          }),
        },
      ],
    },
  } satisfies BetterAuthPlugin;
}
