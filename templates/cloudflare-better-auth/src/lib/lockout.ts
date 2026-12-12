import { useEffect, useState } from 'react';

// A locked-out sign-in: the server says how many seconds are left, so the end does not depend on the two clocks
// agreeing. It is kept for the email that is locked, since others can still sign in from this computer.
interface Lockout {
  email: string;
  until: number;
}

const MINUTE = 60_000;

const sameEmail = (email: string) => email.trim().toLowerCase();

// `message` says when the lockout of the typed email ends, and is empty when that email may try; `start` begins one.
export function useLockout(typedEmail: string) {
  const [lockout, setLockout] = useState<Lockout | null>(null);

  useEffect(() => {
    if (!lockout) return;
    const timer = setTimeout(() => setLockout(null), lockout.until - Date.now());
    return () => clearTimeout(timer);
  }, [lockout]);

  let message = '';
  if (lockout && lockout.email === sameEmail(typedEmail)) {
    const time = new Date(lockout.until).toLocaleTimeString('en', { hour: 'numeric', minute: '2-digit' });
    message = `Too many failed sign-ins. You can try again at ${time}; until then even the right password is refused.`;
  }

  function start(email: string, seconds: number) {
    // Rounded up to a whole minute: the time shown is the moment the button works again, never earlier than the server's.
    const until = Math.ceil((Date.now() + seconds * 1000) / MINUTE) * MINUTE;
    setLockout({ email: sameEmail(email), until });
  }

  return { message, start };
}
