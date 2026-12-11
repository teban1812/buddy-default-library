import { useCallback, useEffect, useState } from 'react';
import type { AuthUser } from '../functions/_lib/types.ts';
import { AppShell } from './components/AppShell.tsx';
import { SignIn } from './components/SignIn.tsx';
import { getCurrentUser, signOutSession } from './lib/auth.ts';
import { useScreen } from './lib/screen.ts';

type SessionState =
  | { status: 'checking' }
  | { status: 'error'; message: string }
  | { status: 'signed-out' }
  | { status: 'signed-in'; user: AuthUser };

function Checking() {
  useScreen('Checking your session', { focus: false });
  return (
    <div aria-busy="true" className="flex min-h-screen items-center justify-center bg-background p-6 text-muted-foreground">
      Checking your session...
    </div>
  );
}

function ConnectionProblem({ message, onTryAgain }: { message: string; onTryAgain: () => void }) {
  const heading = useScreen('Connection problem');
  return (
    <div className="flex min-h-screen items-center justify-center bg-background p-6">
      <section role="alert" className="flex max-w-md flex-col gap-3 rounded-lg border border-border bg-card p-6 text-card-foreground">
        <h1 ref={heading} tabIndex={-1} className="text-lg font-bold">
          Connection problem
        </h1>
        <p className="text-sm text-muted-foreground wrap-anywhere">{message}</p>
        <div>
          <button
            type="button"
            onClick={onTryAgain}
            className="inline-flex min-h-10 cursor-pointer items-center justify-center rounded-md bg-primary px-4 py-2 text-sm font-semibold text-primary-foreground"
          >
            Try again
          </button>
        </div>
      </section>
    </div>
  );
}

function Welcome({ user }: { user: AuthUser }) {
  const heading = useScreen('Welcome');
  return (
    <>
      <h1 ref={heading} tabIndex={-1} className="text-2xl font-bold wrap-anywhere">
        Welcome, {user.name}
      </h1>
      <p className="text-muted-foreground wrap-anywhere">
        Signed in as <span className="font-medium text-foreground">{user.email}</span> (role:{' '}
        <span className="font-medium text-foreground">{user.role}</span>). The project&apos;s first screens will
        appear here.
      </p>
    </>
  );
}

// The application asks the server who is signed in (GET /api/me, behind the session middleware) and shows
// the sign-in, the shell, or what went wrong with a way to try again: never a blank page.
export function App() {
  const [session, setSession] = useState<SessionState>({ status: 'checking' });

  const checkSession = useCallback(async () => {
    setSession({ status: 'checking' });
    try {
      const user = await getCurrentUser();
      setSession(user ? { status: 'signed-in', user } : { status: 'signed-out' });
    } catch (error) {
      const message =
        error instanceof TypeError
          ? 'The server cannot be reached. Check that it is running.'
          : error instanceof Error
            ? error.message
            : 'Your session cannot be checked right now.';
      setSession({ status: 'error', message });
    }
  }, []);

  useEffect(() => {
    void checkSession();
  }, [checkSession]);

  async function signOut() {
    try {
      await signOutSession();
    } catch (error) {
      // Even when the network fails, the page forgets the user and asks to sign in again; the server's
      // session then ends on its own when it expires.
      console.warn('The server could not be told about the sign-out.', error);
    }
    setSession({ status: 'signed-out' });
  }

  if (session.status === 'checking') return <Checking />;

  if (session.status === 'error') {
    return <ConnectionProblem message={session.message} onTryAgain={() => void checkSession()} />;
  }

  if (session.status === 'signed-out') {
    const requestedProtectedPath =
      typeof window !== 'undefined' && window.location.pathname && window.location.pathname !== '/';
    const notice = requestedProtectedPath ? 'Sign in to open that page.' : undefined;
    return <SignIn notice={notice} onSignedIn={(user) => setSession({ status: 'signed-in', user })} />;
  }

  return (
    <AppShell user={session.user} onSignOut={signOut}>
      <Welcome user={session.user} />
    </AppShell>
  );
}
