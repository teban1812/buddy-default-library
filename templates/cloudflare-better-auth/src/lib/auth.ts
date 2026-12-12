// Client calls to Better Auth (/api/auth/*) and the protected /api/me endpoint.
// Sessions live only in Better Auth's HttpOnly cookie (standard SEC-4): nothing is stored in localStorage.
import type { AuthUser, UserRole } from '../../functions/_lib/types.ts';

interface AuthPayload {
  user?: {
    id: string;
    email: string;
    name: string;
    role?: string;
  };
  error?: string;
  message?: string;
}

// The sign-in is locked out after failed attempts; the server says for how many seconds (X-Retry-After).
export class SignInLocked extends Error {
  readonly retryAfter: number;

  constructor(retryAfter: number) {
    super('Too many failed sign-ins. Try again later.');
    this.retryAfter = retryAfter;
  }
}

function toAuthUser(raw: AuthPayload['user']): AuthUser | null {
  if (!raw?.id || !raw.email || !raw.name) return null;
  const role: UserRole = raw.role === 'admin' ? 'admin' : 'readonly';
  return { id: raw.id, email: raw.email, name: raw.name, role };
}

function errorMessage(payload: AuthPayload | null, status: number, fallback: string): string {
  if (status === 429) {
    return 'Too many attempts. Wait a moment and try again.';
  }
  return payload?.message ?? payload?.error ?? fallback;
}

export async function getCurrentUser(): Promise<AuthUser | null> {
  const response = await fetch('/api/me', { credentials: 'same-origin' });
  if (response.status === 401) return null;
  if (!response.ok) {
    throw new Error('Your session cannot be checked right now.');
  }
  const payload = (await response.json()) as AuthPayload;
  return toAuthUser(payload.user);
}

export async function signInWithEmail(email: string, password: string): Promise<AuthUser> {
  const response = await fetch('/api/auth/sign-in/email', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify({ email, password }),
  });
  const retryAfter = Number(response.headers.get('X-Retry-After'));
  if (response.status === 429 && retryAfter > 0) throw new SignInLocked(retryAfter);
  const payload = (await response.json().catch(() => null)) as AuthPayload | null;
  const user = toAuthUser(payload?.user);
  if (!response.ok || !user) {
    throw new Error(errorMessage(payload, response.status, 'You could not be signed in. Check your details and try again.'));
  }
  return user;
}

export async function signUpWithEmail(name: string, email: string, password: string): Promise<AuthUser> {
  const response = await fetch('/api/auth/sign-up/email', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify({ name, email, password }),
  });
  const payload = (await response.json().catch(() => null)) as AuthPayload | null;
  const user = toAuthUser(payload?.user);
  if (!response.ok || !user) {
    throw new Error(errorMessage(payload, response.status, 'Your account could not be created. Check your details and try again.'));
  }
  return user;
}

export async function signOutSession(): Promise<void> {
  await fetch('/api/auth/sign-out', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    credentials: 'same-origin',
    body: JSON.stringify({}),
  });
}
