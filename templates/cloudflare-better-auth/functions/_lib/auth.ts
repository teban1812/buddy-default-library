// Creates a Better Auth instance bound to the request's D1 database and origin.
// Rules SEC-3 through SEC-7: email/password auth, HttpOnly cookie sessions, two roles (admin, readonly)
// with self-registration locked to readonly (input: false), Better Auth's D1-backed rate limiter and the limit on
// failed sign-ins (sign-in-limit.ts).
import { betterAuth } from 'better-auth';
import { signInLimit } from './sign-in-limit.ts';
import type { AuthUser, Env, UserRole } from './types.ts';

export function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8' },
  });
}

export function normalizeRole(role: unknown): UserRole {
  return role === 'admin' ? 'admin' : 'readonly';
}

export function createAuth(env: Env, request: Request) {
  if (!env.BETTER_AUTH_SECRET || env.BETTER_AUTH_SECRET.length < 32) {
    throw new Error(
      'BETTER_AUTH_SECRET is missing or too short (at least 32 characters). Run `npm run setup` to create .dev.vars locally, or set it as a Cloudflare secret.',
    );
  }

  const origin = new URL(request.url).origin;

  return betterAuth({
    // Better Auth auto-detects Cloudflare D1 databases at runtime.
    database: env.DB as Parameters<typeof betterAuth>[0]['database'],
    baseURL: origin,
    trustedOrigins: [origin],
    secret: env.BETTER_AUTH_SECRET,
    emailAndPassword: {
      enabled: true,
    },
    user: {
      additionalFields: {
        role: {
          type: 'string',
          required: true,
          defaultValue: 'readonly',
          // Never allow self-registration or profile updates to assign a role (SEC-3).
          input: false,
        },
      },
    },
    rateLimit: {
      enabled: true,
      storage: 'database',
      window: 900,
      max: 100,
      customRules: {
        // The built-in limiter counts every request, successful sign-ins too: the sign-in is limited on failures
        // only, by the plugin below (SEC-7).
        '/sign-in/email': false,
      },
    },
    plugins: [signInLimit(env.DB)],
    advanced: {
      ipAddress: {
        ipAddressHeaders: ['cf-connecting-ip'],
      },
    },
  });
}

export async function getSessionUser(env: Env, request: Request): Promise<AuthUser | null> {
  const auth = createAuth(env, request);
  const session = await auth.api.getSession({ headers: request.headers });
  if (!session?.user) return null;

  return {
    id: session.user.id,
    email: session.user.email,
    name: session.user.name,
    role: normalizeRole((session.user as { role?: unknown }).role),
  };
}
