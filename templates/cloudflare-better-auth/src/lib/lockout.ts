import { useEffect, useState } from 'react';

// A sign-in refused by the limiter: the server says how many seconds are left, so the end does not depend on the two
// clocks agreeing. The limit is of the network address, so it holds whatever email is typed.
const MINUTE = 60_000;

// `message` says when the wait ends, and is empty when a sign-in may be tried; `start` begins a wait.
export function useLockout() {
  const [until, setUntil] = useState<number | null>(null);

  useEffect(() => {
    if (until === null) return;
    const timer = setTimeout(() => setUntil(null), until - Date.now());
    return () => clearTimeout(timer);
  }, [until]);

  let message = '';
  if (until !== null) {
    const time = new Date(until).toLocaleTimeString('en', { hour: 'numeric', minute: '2-digit' });
    message = `Too many sign-in attempts from this network. You can try again at ${time}; until then even the right password is refused.`;
  }

  function start(seconds: number) {
    // Rounded up to a whole minute: the time shown is the moment the button works again, never earlier than the server's.
    setUntil(Math.ceil((Date.now() + seconds * 1000) / MINUTE) * MINUTE);
  }

  return { message, start };
}
