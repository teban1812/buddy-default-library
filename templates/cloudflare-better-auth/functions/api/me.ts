// Protected endpoint returning the currently signed-in user (behind functions/api/_middleware.ts).
import { jsonResponse } from '../_lib/auth.ts';
import type { AuthUser, PagesFunction } from '../_lib/types.ts';

export const onRequestGet: PagesFunction<{ user?: AuthUser }> = async ({ data }) => {
  return jsonResponse({ user: data.user });
};
