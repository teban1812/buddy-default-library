// Admin-only endpoint (behind functions/api/_middleware.ts): readonly users get 403, unauthenticated get 401.
import { jsonResponse } from '../../_lib/auth.ts';
import type { AuthUser, PagesFunction } from '../../_lib/types.ts';

export const onRequestGet: PagesFunction<{ user?: AuthUser }> = async ({ data }) => {
  return jsonResponse({ ok: true, role: data.user?.role });
};
