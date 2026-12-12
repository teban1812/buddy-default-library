import { useState } from 'react';
import { Icon } from './Icon.tsx';

const KEY = 'theme-mode';

// The choice is a UI preference, not a secret: it is kept in localStorage. Without one, the system's decides.
function initialDark(): boolean {
  try {
    const stored = localStorage.getItem(KEY);
    if (stored) return stored === 'dark';
  } catch (error) {
    console.warn('The light/dark choice cannot be read; the system preference is used.', error);
  }
  return window.matchMedia?.('(prefers-color-scheme: dark)').matches ?? false;
}

export function ModeToggle() {
  const [dark, setDark] = useState(() => {
    const value = initialDark();
    document.documentElement.classList.toggle('dark', value);
    return value;
  });

  function toggle() {
    const next = !dark;
    setDark(next);
    document.documentElement.classList.toggle('dark', next);
    try {
      localStorage.setItem(KEY, next ? 'dark' : 'light');
    } catch (error) {
      console.warn('The light/dark choice cannot be kept; it lasts until the page is closed.', error);
    }
  }

  const label = dark ? 'Switch to light mode' : 'Switch to dark mode';
  return (
    <button
      type="button"
      onClick={toggle}
      aria-label={label}
      title={label}
      className="btn btn-icon shrink-0"
    >
      <Icon name={dark ? 'sun' : 'moon'} />
    </button>
  );
}
