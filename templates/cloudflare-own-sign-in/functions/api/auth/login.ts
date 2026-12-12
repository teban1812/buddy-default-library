import type { PagesFunction, UserRole } from '../../_lib/types.ts';
import { spendPasswordWork, verifyPassword } from '../../_lib/crypto.ts';
import { buildSessionCookie, createSession, jsonResponse } from '../../_lib/session.ts';
import { clearFailures, lockedUntil, networkAddress, recordFailure } from '../../_lib/sign-in-limit.ts';

interface LoginBody {
  email?: unknown;
  password?: unknown;
}

interface UserRow {
  id: string;
  email: string;
  name: string;
  role: UserRole;
  password_hash: string;
  active: number;
}

// The same answer for an unknown email and a wrong password, so the sign-in does not tell which accounts exist.
const WRONG_CREDENTIALS = 'The email or the password is not correct.';
// After 5 failures for one email from one address, or 20 from one address whatever the email (R310); the same
// for every email typed, known or not.
const MUST_WAIT = 'Too many failed sign-ins. Try again later.';

// The refusal says how long is left (Retry-After, in seconds), so the screen can show when the wait ends.
function mustWait(until: number): Response {
  const seconds = Math.max(1, Math.ceil((until - Date.now()) / 1000));
  return jsonResponse({ error: MUST_WAIT, retryAfter: seconds }, 429, { 'Retry-After': String(seconds) });
}

// The longest an email address can be (RFC 5321) and a password the sign-in will hash: longer input is refused before it is
// hashed or kept as a count.
const MAX_EMAIL_LENGTH = 254;
const MAX_PASSWORD_LENGTH = 1024;

export const onRequestPost: PagesFunction = async (context) => {
  let body: LoginBody;
  try {
    body = (await context.request.json()) as LoginBody;
  } catch {
    return jsonResponse({ error: 'The request body must be valid JSON.' }, 400);
  }
  if (typeof body !== 'object' || body === null || Array.isArray(body)) {
    return jsonResponse({ error: 'Enter your email and your password.' }, 400);
  }

  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  const typedPassword = typeof body.password === 'string' ? body.password : '';
  if (email.length > MAX_EMAIL_LENGTH) {
    return jsonResponse({ error: `The email is too long: use at most ${MAX_EMAIL_LENGTH} characters.` }, 400);
  }
  if (!email || !typedPassword || typedPassword.length > MAX_PASSWORD_LENGTH) {
    return jsonResponse({ error: 'Enter your email and your password.' }, 400);
  }

  const address = networkAddress(context.request);
  const waiting = await lockedUntil(context.env.DB, address, email);
  if (waiting) return mustWait(waiting);

  const user = await context.env.DB.prepare(
    'SELECT id, email, name, role, password_hash, active FROM users WHERE lower(email) = ?',
  )
    .bind(email)
    .first<UserRow>();
  // An email with no account, or a disabled one, still computes a password hash, so it answers in the same time.
  let passwordIsRight = false;
  if (user && user.active === 1) {
    passwordIsRight = await verifyPassword(typedPassword, user.password_hash);
  } else {
    await spendPasswordWork(typedPassword);
  }
  if (!user || !passwordIsRight) {
    // A guess that went past the limit while others were running is told to wait, not that it was wrong.
    const until = await recordFailure(context.env.DB, address, email);
    if (until) return mustWait(until);
    return jsonResponse({ error: WRONG_CREDENTIALS }, 401);
  }

  await clearFailures(context.env.DB, address, email);

  const { token } = await createSession(context.env.DB, user.id);
  return jsonResponse(
    { user: { id: user.id, email: user.email, name: user.name, role: user.role } },
    200,
    { 'Set-Cookie': buildSessionCookie(token, context.request) },
  );
};
