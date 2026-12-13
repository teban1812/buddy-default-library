import { useEffect, useState } from 'react'
import { Monitor, Moon, Sun } from 'lucide-react'
import { Button } from '@/components/ui/button'

const KEY = 'theme-mode'
type Mode = 'system' | 'light' | 'dark'

// The choice is a UI preference, not a secret: it is kept in localStorage. "System" keeps nothing, so the
// system's setting decides (index.html applies it before the first paint).
function storedMode(): Mode {
  try {
    const stored = localStorage.getItem(KEY)
    if (stored === 'light' || stored === 'dark') return stored
  } catch (error) {
    console.warn('The light/dark choice cannot be read; the system preference is used.', error)
  }
  return 'system'
}

const choices: { mode: Mode; label: string; icon: typeof Sun }[] = [
  { mode: 'system', label: 'System', icon: Monitor },
  { mode: 'light', label: 'Light', icon: Sun },
  { mode: 'dark', label: 'Dark', icon: Moon },
]

export function ModeToggle() {
  const [mode, setMode] = useState<Mode>(storedMode)

  // Applies the choice; while it is "system", follows the system's setting as it changes (dark at night).
  useEffect(() => {
    const query = window.matchMedia?.('(prefers-color-scheme: dark)')
    const apply = () => document.documentElement.classList.toggle('dark', mode === 'dark' || (mode === 'system' && !!query?.matches))
    apply()
    if (mode !== 'system' || !query) return
    query.addEventListener('change', apply)
    return () => query.removeEventListener('change', apply)
  }, [mode])

  function choose(next: Mode) {
    setMode(next)
    try {
      if (next === 'system') localStorage.removeItem(KEY)
      else localStorage.setItem(KEY, next)
    } catch (error) {
      console.warn('The light/dark choice cannot be kept; it lasts until the page is closed.', error)
    }
  }

  return (
    <div role="group" aria-label="Colour theme" className="flex gap-1">
      {choices.map(({ mode: value, label, icon: Icon }) => (
        <Button
          key={value}
          variant="outline"
          size="icon"
          onClick={() => choose(value)}
          aria-label={label}
          title={label}
          aria-pressed={mode === value}
          className="aria-pressed:border-primary aria-pressed:bg-primary dark:aria-pressed:bg-primary aria-pressed:text-primary-foreground aria-pressed:[background:var(--primary-background,var(--primary))] aria-pressed:not-focus-visible:[box-shadow:var(--primary-shadow,var(--button-shadow,none))] aria-pressed:hover:[background:var(--primary-background,var(--primary))] aria-pressed:hover:brightness-108"
        >
          <Icon />
        </Button>
      ))}
    </div>
  )
}
