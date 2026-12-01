// Runs before every Function under /api: /api/auth/* is handled by Better Auth; every other endpoint
// requires a valid Better Auth session (401 without one), and a read-only account gets 403 when trying
// to change data or reach an admin-only endpoint (/api/admin/*).
import { getSessionUser, jsonResponse } from '../_lib/auth.ts';
import type { AuthUser, PagesFunction } from '../_lib/types.ts';

const MUTATION_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export const onRequest: PagesFunction<{ user?: AuthUser }> = async (context) => {
  const { request, env } = context;
  const { pathname } = new URL(request.url);

  if (pathname === '/api/auth' || pathname.startsWith('/api/auth/')) {
    return context.next();
  }

  const user = await getSessionUser(env, request);
  if (!user) {
    return jsonResponse({ error: 'Sign in to see this information.' }, 401);
  }

  const isAdminOnlyPath = pathname === '/api/admin' || pathname.startsWith('/api/admin/');
  const isMutation = MUTATION_METHODS.has(request.method.toUpperCase());
  if ((isAdminOnlyPath || isMutation) && user.role !== 'admin') {
    return jsonResponse({ error: 'Your account can only read; it cannot change data.' }, 403);
  }

  context.data.user = user;
  return context.next();
};
