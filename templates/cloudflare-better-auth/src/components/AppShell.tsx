import { useState, type ReactNode } from 'react';
import type { AuthUser } from '../../functions/_lib/types.ts';
import { BrandMark, Icon } from './Icon.tsx';
import { ModeToggle } from './ModeToggle.tsx';
import { NAVIGATION } from '../navigation.ts';

interface AppShellProps {
  /** The screen's name, shown in the header bar. */
  title: string;
  user: AuthUser;
  onSignOut: () => Promise<void>;
  children: ReactNode;
}

const ROLE_LABELS = { admin: 'Can change data', readonly: 'Read only' } as const;

// The initials of the first two words of a name, as a small picture of who is signed in.
const initials = (name: string) =>
  name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((word) => [...word][0]?.toUpperCase())
    .join('');

// The frame every screen lives in: the navigation with the application's name and who is signed in, and the header
// with the screen's name, the light/dark switch and the way out. Its look is in src/look.css, and src/navigation.ts
// says whether the navigation is at the side or across the top. The project adds its screens to the navigation,
// marking the current one with aria-current="page".
export function AppShell({ title, user, onSignOut, children }: AppShellProps) {
  const [signingOut, setSigningOut] = useState(false);

  async function handleSignOut() {
    setSigningOut(true);
    try {
      await onSignOut();
    } finally {
      setSigningOut(false);
    }
  }

  return (
    <div className="app-shell" data-navigation={NAVIGATION}>
      {/* DSN-16: the navigation and the header repeat on every screen, so a keyboard user can skip them. */}
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-50 focus:rounded-md focus:bg-card focus:px-3 focus:py-2 focus:text-foreground"
      >
        Skip to content
      </a>
      <nav aria-label="Main" className="app-side">
        <div className="brand">
          <BrandMark />
          <span>buddy-app</span>
        </div>
        <ul className="nav-list">
          <li>
            <a href="/" aria-current="page" className="nav-item">
              <Icon name="home" />
              Home
            </a>
          </li>
        </ul>
        <div className="app-user">
          <span className="avatar" aria-hidden="true">
            {initials(user.name)}
          </span>
          {/* A long name wraps inside its own block (DSN-5). */}
          <div className="min-w-0 wrap-anywhere">
            <div className="text-sm font-semibold">{user.name}</div>
            <div className="text-xs text-muted-foreground">{ROLE_LABELS[user.role]}</div>
          </div>
        </div>
      </nav>

      <header className="app-bar">
        {/* The header shares the content's container, so both start at the same left edge. */}
        <div className="mx-auto flex min-h-14 w-full max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-2 md:px-6">
          <span className="screen-title min-w-0 wrap-anywhere">{title}</span>
          {/* The two buttons keep their size (DSN-4). */}
          <div className="flex items-center gap-2">
            <ModeToggle />
            <button type="button" onClick={() => void handleSignOut()} disabled={signingOut} className="btn shrink-0">
              {signingOut ? 'Signing out...' : 'Sign out'}
            </button>
          </div>
        </div>
      </header>

      <main id="main-content" tabIndex={-1} className="app-main mx-auto flex w-full max-w-5xl flex-col gap-5 p-4 md:p-6">
        {user.role === 'readonly' && (
          <div role="status" className="message message-notice">
            <Icon name="lock" />
            Your account can read, but not create, change or delete.
          </div>
        )}
        {children}
      </main>
    </div>
  );
}
