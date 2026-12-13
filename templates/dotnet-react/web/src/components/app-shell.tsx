import type { ReactNode } from 'react'
import { House } from 'lucide-react'
import { BrandMark } from '@/components/brand-mark'
import { ModeToggle } from '@/components/mode-toggle'
import { NAVIGATION } from '@/navigation'

interface AppShellProps {
  /** The screen's name, shown in the header bar. */
  title: string
  children: ReactNode
}

// The frame every screen lives in: the navigation with the application's name, and the header with the screen's
// name and the colour choice. Its look is in src/look.css, and src/navigation.ts says whether the navigation is at
// the side or across the top. The project adds its screens to the navigation, marking the current one with
// aria-current="page".
export function AppShell({ title, children }: AppShellProps) {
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
              <House className="size-4 shrink-0" aria-hidden="true" />
              Home
            </a>
          </li>
        </ul>
      </nav>

      <header className="app-bar">
        {/* The header shares the content's container, so both start at the same left edge. */}
        <div className="mx-auto flex min-h-14 w-full max-w-5xl flex-wrap items-center justify-between gap-3 px-4 py-2 md:px-6">
          <span className="screen-title min-w-0 wrap-anywhere">{title}</span>
          <ModeToggle />
        </div>
      </header>

      <main id="main-content" tabIndex={-1} className="app-main mx-auto flex w-full max-w-5xl flex-col gap-5 p-4 md:p-6">
        {children}
      </main>
    </div>
  )
}
