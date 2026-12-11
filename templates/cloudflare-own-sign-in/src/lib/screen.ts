import { useEffect, useRef } from 'react';

const APP_NAME = 'buddy-app';

// What a new screen does for the people who cannot see it change (WCAG 2.4.2, DSN-2): the page title names the
// screen, and focus lands on the screen's heading (give it `tabIndex={-1}` and this ref). The project's own
// screens call it the same way: `const heading = useScreen('Reports');`.
export function useScreen(title: string, { focus = true }: { focus?: boolean } = {}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    document.title = `${title} - ${APP_NAME}`;
    if (focus) heading.current?.focus();
  }, [title, focus]);
  return heading;
}
