// Catch-all Pages Function forwarding /api/auth/* requests (sign-up, sign-in, sign-out, get-session)
// to Better Auth.
import { createAuth } from '../../_lib/auth.ts';
import type { PagesFunction } from '../../_lib/types.ts';

export const onRequest: PagesFunction = async ({ env, request }) => {
  const auth = createAuth(env, request);
  return auth.handler(request);
};
