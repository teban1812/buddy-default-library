import { useCallback, useEffect, useState } from 'react';
import type { AuthUser } from '../functions/_lib/types.ts';
import { AppShell } from './components/AppShell.tsx';
import { BrandMark, Icon } from './components/Icon.tsx';
import { SignIn } from './components/SignIn.tsx';
import { useScreen } from './lib/screen.ts';

type SessionState =
  | { status: 'checking' }
  | { status: 'error'; message: string }
  | { status: 'signed-out' }
  | { status: 'signed-in'; user: AuthUser };

function Checking() {
  useScreen('Checking your session', { focus: false });
  return (
    <div aria-busy="true" className="screen-center flex-col gap-3 text-sm text-muted-foreground">
      <BrandMark />
      Checking your session...
    </div>
  );
}

function ConnectionProblem({ message, onTryAgain }: { message: string; onTryAgain: () => void }) {
  const heading = useScreen('Connection problem');
  return (
    <div className="screen-center">
      <section role="alert" className="card flex w-full max-w-md flex-col items-start gap-3 p-6">
        <div className="brand px-0">
          <BrandMark />
          <span>buddy-app</span>
        </div>
        <h1 ref={heading} tabIndex={-1} className="flex items-center gap-2 text-lg font-bold">
          <span className="text-destructive">
            <Icon name="alert" />
          </span>
          Connection problem
        </h1>
        <p className="text-sm text-muted-foreground wrap-anywhere">{message}</p>
        <button type="button" onClick={onTryAgain} className="btn btn-primary">
          Try again
        </button>
      </section>
    </div>
  );
}

function Welcome({ user }: { user: AuthUser }) {
  const heading = useScreen('Welcome');
  return (
    <section className="card flex flex-col items-center gap-3 px-6 py-12 text-center">
      <span className="empty-mark">
        <Icon name="inbox" />
      </span>
      <h1 ref={heading} tabIndex={-1} className="max-w-full text-xl font-bold wrap-anywhere">
        Welcome, {user.name}
      </h1>
      <p className="text-sm text-muted-foreground">You are signed in. The project's first screens will appear here.</p>
    </section>
  );
}

// The application asks the server who is signed in (GET /api/auth/me) and shows the sign-in, the shell, or
// what went wrong with a way to try again: never a blank page.
export function App() {
  const [session, setSession] = useState<SessionState>({ status: 'checking' });

  const checkSession = useCallback(async () => {
    setSession({ status: 'checking' });
    try {
      const response = await fetch('/api/auth/me', { credentials: 'same-origin' });
      if (response.status === 401) return setSession({ status: 'signed-out' });
      if (!response.ok) return setSession({ status: 'error', message: 'Your session cannot be checked right now.' });
      const data = (await response.json()) as { user?: AuthUser };
      setSession(data.user ? { status: 'signed-in', user: data.user } : { status: 'signed-out' });
    } catch {
      setSession({ status: 'error', message: 'The server cannot be reached. Check that it is running.' });
    }
  }, []);

  useEffect(() => {
    void checkSession();
  }, [checkSession]);

  async function signOut() {
    try {
      await fetch('/api/auth/logout', { method: 'POST', credentials: 'same-origin' });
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
    return <SignIn onSignedIn={(user) => setSession({ status: 'signed-in', user })} />;
  }

  return (
    <AppShell title="Home" user={session.user} onSignOut={signOut}>
      <Welcome user={session.user} />
    </AppShell>
  );
}
