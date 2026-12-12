// The limit on failed sign-ins (R307, R309, R310), counted in D1's sign_in_attempts table:
// - per email and network address: 5 failures within 15 minutes make that email wait 15 minutes from that
//   address, whatever password comes next, so a real user signing in from elsewhere is not locked out;
// - per address, whatever the email: 20 failures within 15 minutes make that whole address wait 15 minutes, so
//   one source cannot try many emails.
// Any typed email is counted, known or not, so the wait never tells which accounts exist.
import type { D1Database } from './types.ts';

export const MAX_FAILURES = 5;
export const MAX_FAILURES_PER_ADDRESS = 20;
export const WINDOW_MS = 15 * 60 * 1000;
export const WAIT_MS = 15 * 60 * 1000;

// The row that counts the address as a whole has no email.
const ANY_EMAIL = '';
// Cloudflare sets CF-Connecting-IP on every request it serves; a local test has none, and counts under this one.
const UNKNOWN_ADDRESS = 'unknown';

interface AttemptRow {
  failures: number;
  first_failed_at: string;
  locked_until: string | null;
}

export function networkAddress(request: Request): string {
  return request.headers.get('CF-Connecting-IP')?.trim() || UNKNOWN_ADDRESS;
}

async function read(db: D1Database, address: string, email: string): Promise<AttemptRow | null> {
  return db
    .prepare('SELECT failures, first_failed_at, locked_until FROM sign_in_attempts WHERE address = ? AND email = ?')
    .bind(address, email)
    .first<AttemptRow>();
}

function endOfWait(row: AttemptRow | null, now: number): number {
  const ends = row?.locked_until ? new Date(row.locked_until).getTime() : 0;
  return ends > now ? ends : 0;
}

// When the wait of this email at this address ends (its own, or the whole address's), or null when it may try.
export async function lockedUntil(db: D1Database, address: string, email: string): Promise<number | null> {
  const now = Date.now();
  const ends = Math.max(
    endOfWait(await read(db, address, email), now),
    endOfWait(await read(db, address, ANY_EMAIL), now),
  );
  return ends || null;
}

// One statement reads, counts and writes, so concurrent failures cannot overwrite each other's count (a read, then a
// write, lets 40 parallel guesses all see the same number). It answers how many failures the row holds now.
async function count(db: D1Database, address: string, email: string, limit: number, now: number): Promise<number> {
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

// Counts a failed sign-in. When it went past a limit (the 6th for that email, the 21st for that address) it answers
// when the wait ends: requests that were already running when the limit was reached are told to wait, as later ones are.
export async function recordFailure(db: D1Database, address: string, email: string): Promise<number | null> {
  const now = Date.now();
  const forEmail = await count(db, address, email, MAX_FAILURES, now);
  const forAddress = await count(db, address, ANY_EMAIL, MAX_FAILURES_PER_ADDRESS, now);
  // Forget the counts that no longer matter, so emails and addresses seen once do not pile up.
  const stale = new Date(now - Math.max(WINDOW_MS, WAIT_MS)).toISOString();
  await db
    .prepare('DELETE FROM sign_in_attempts WHERE first_failed_at < ? AND (locked_until IS NULL OR locked_until < ?)')
    .bind(stale, new Date(now).toISOString())
    .run();
  return forEmail > MAX_FAILURES || forAddress > MAX_FAILURES_PER_ADDRESS ? now + WAIT_MS : null;
}

// A successful sign-in clears its email's count at that address; the address's own count stays, so signing in
// with one known account does not reset a guess at many others.
export async function clearFailures(db: D1Database, address: string, email: string): Promise<void> {
  await db.prepare('DELETE FROM sign_in_attempts WHERE address = ? AND email = ?').bind(address, email).run();
}
