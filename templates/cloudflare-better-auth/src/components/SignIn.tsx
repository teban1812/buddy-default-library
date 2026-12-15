import { useRef, useState, type FormEvent } from 'react';
import type { AuthUser } from '../../functions/_lib/types.ts';
import { SignInLocked, signInWithEmail, signUpWithEmail } from '../lib/auth.ts';
import { PASSWORD_HELP } from '../lib/help.ts';
import { useLockout } from '../lib/lockout.ts';
import { useScreen } from '../lib/screen.ts';
import { BrandMark, Icon } from './Icon.tsx';
import { ModeToggle } from './ModeToggle.tsx';

interface SignInProps {
  onSignedIn: (user: AuthUser) => void;
  notice?: string;
}

type AuthMode = 'sign-in' | 'sign-up';

const MIN_PASSWORD = 8;

// What each field needs, said as what to do. The same checks run when the form is sent and, for a field that
// already shows an error, as its value changes: the error goes away the moment the value is valid (DSN-3).
const checkName = (value: string, mode: AuthMode) => (mode === 'sign-up' && !value.trim() ? 'Enter your name.' : '');
const checkEmail = (value: string) => (value.trim() ? '' : 'Enter your email.');
const checkPassword = (value: string, mode: AuthMode) =>
  !value
    ? 'Enter your password.'
    : mode === 'sign-up' && value.length < MIN_PASSWORD
      ? `Use at least ${MIN_PASSWORD} characters for your password.`
      : '';

// Every field has its label; an error says what to do, next to its field, and keeps what was typed (DSN-3).
export function SignIn({ onSignedIn, notice }: SignInProps) {
  const [mode, setMode] = useState<AuthMode>('sign-in');
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [nameError, setNameError] = useState('');
  const [emailError, setEmailError] = useState('');
  const [passwordError, setPasswordError] = useState('');
  const [formError, setFormError] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const nameInput = useRef<HTMLInputElement>(null);
  const emailInput = useRef<HTMLInputElement>(null);
  const passwordInput = useRef<HTMLInputElement>(null);
  const heading = useScreen(mode === 'sign-up' ? 'Create account' : 'Sign in');
  const lockout = useLockout();
  // The wait holds the sign-in only, not the create-account form.
  const lockedMessage = mode === 'sign-in' ? lockout.message : '';

  function switchMode(next: AuthMode) {
    setMode(next);
    setNameError('');
    setEmailError('');
    setPasswordError('');
    setFormError('');
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (lockedMessage) return;
    setFormError('');
    const trimmedName = name.trim();
    const trimmedEmail = email.trim();

    const nextNameError = checkName(name, mode);
    const nextEmailError = checkEmail(email);
    const nextPasswordError = checkPassword(password, mode);

    setNameError(nextNameError);
    setEmailError(nextEmailError);
    setPasswordError(nextPasswordError);
    if (nextNameError || nextEmailError || nextPasswordError) {
      // Sending with errors takes the person to the first one; its message is read with the field.
      const first = nextNameError ? nameInput : nextEmailError ? emailInput : passwordInput;
      first.current?.focus();
      return;
    }

    setSubmitting(true);
    try {
      const user =
        mode === 'sign-up'
          ? await signUpWithEmail(trimmedName, trimmedEmail, password)
          : await signInWithEmail(trimmedEmail, password);
      onSignedIn(user);
    } catch (error) {
      // A refusal or a failure of the server takes the person back to the first field, where the message is read
      // (the button they pressed is unavailable while it is sent and would leave the focus nowhere).
      (mode === 'sign-up' ? nameInput : emailInput).current?.focus();
      if (error instanceof SignInLocked) {
        lockout.start(error.retryAfter);
      } else if (error instanceof TypeError) {
        setFormError('The server cannot be reached. Check your connection and try again.');
      } else if (error instanceof Error) {
        setFormError(error.message);
      } else {
        setFormError('You could not be signed in. Check your details and try again.');
      }
    } finally {
      setSubmitting(false);
    }
  }

  const isSignUp = mode === 'sign-up';

  return (
    <div className="screen-center">
      <main className="card w-full max-w-md p-6">
        <div className="mb-5 flex items-start justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <BrandMark />
            <div>
              <h1 ref={heading} tabIndex={-1}>{isSignUp ? 'Create account' : 'Sign in'}</h1>
              <p className="text-sm text-muted-foreground">buddy-app</p>
            </div>
          </div>
          <ModeToggle />
        </div>

        {isSignUp && (
          <p className="mb-4 text-sm text-muted-foreground">
            A new account may not give you access to your work until your administrator grants it.
          </p>
        )}

        {notice && !formError && !lockedMessage && (
          <div role="status" className="message message-notice mb-4">
            {notice}
          </div>
        )}

        {(lockedMessage || formError) && (
          <div
            id="sign-in-failure"
            role="alert"
            className="message message-error mb-4"
          >
            <Icon name="alert" />
            {lockedMessage || formError}
          </div>
        )}

        <form onSubmit={handleSubmit} noValidate className="flex flex-col gap-4">
          <p className="text-sm text-muted-foreground">All fields are required.</p>
          {isSignUp && (
            <div className="flex flex-col gap-1.5">
              <label htmlFor="sign-up-name" className="text-sm font-medium">
                Name
              </label>
              <input
                id="sign-up-name"
                type="text"
                autoComplete="name"
                value={name}
                onChange={(e) => {
                  setName(e.target.value);
                  if (nameError) setNameError(checkName(e.target.value, mode));
                }}
                aria-invalid={Boolean(nameError)}
                aria-describedby={nameError ? 'sign-up-name-error' : undefined}
                ref={nameInput}
                className="field"
                required
              />
              {nameError && (
                <span id="sign-up-name-error" role="alert" className="field-error">
                  <Icon name="alert" />
                  {nameError}
                </span>
              )}
            </div>
          )}

          <div className="flex flex-col gap-1.5">
            <label htmlFor="sign-in-email" className="text-sm font-medium">
              Email
            </label>
            <input
              id="sign-in-email"
              type="email"
              autoComplete="username"
              value={email}
              onChange={(e) => {
                setEmail(e.target.value);
                if (emailError) setEmailError(checkEmail(e.target.value));
              }}
              aria-invalid={Boolean(emailError)}
              aria-describedby={emailError ? 'sign-in-email-error' : undefined}
              ref={emailInput}
              className="field"
              required
            />
            {emailError && (
              <span id="sign-in-email-error" role="alert" className="field-error">
                <Icon name="alert" />
                {emailError}
              </span>
            )}
          </div>

          <div className="flex flex-col gap-1.5">
            <label htmlFor="sign-in-password" className="text-sm font-medium">
              Password
            </label>
            <input
              id="sign-in-password"
              type="password"
              autoComplete={isSignUp ? 'new-password' : 'current-password'}
              value={password}
              onChange={(e) => {
                setPassword(e.target.value);
                if (passwordError) setPasswordError(checkPassword(e.target.value, mode));
              }}
              aria-invalid={Boolean(passwordError)}
              aria-describedby={
                [isSignUp ? 'sign-in-password-hint' : '', passwordError ? 'sign-in-password-error' : ''].filter(Boolean).join(' ') ||
                undefined
              }
              ref={passwordInput}
              className="field"
              required
            />
            {isSignUp && (
              <span id="sign-in-password-hint" className="text-sm text-muted-foreground">
                At least {MIN_PASSWORD} characters.
              </span>
            )}
            {passwordError && (
              <span id="sign-in-password-error" role="alert" className="field-error">
                <Icon name="alert" />
                {passwordError}
              </span>
            )}
          </div>

          <button
            type="submit"
            disabled={submitting || Boolean(lockedMessage)}
            aria-describedby={lockedMessage ? 'sign-in-failure' : undefined}
            className="btn btn-primary mt-1 w-full"
          >
            {submitting
              ? isSignUp
                ? 'Creating account...'
                : 'Signing in...'
              : isSignUp
                ? 'Create account'
                : 'Sign in'}
          </button>
        </form>

        {!isSignUp && <p className="mt-4 text-center text-sm text-muted-foreground">{PASSWORD_HELP}</p>}

        <div className="mt-4 border-t border-border pt-4 text-center text-sm text-muted-foreground">
          {isSignUp ? (
            <button
              type="button"
              onClick={() => switchMode('sign-in')}
              className="btn-link"
            >
              Already have an account? Sign in
            </button>
          ) : (
            <button
              type="button"
              onClick={() => switchMode('sign-up')}
              className="btn-link"
            >
              Need an account? Create one
            </button>
          )}
        </div>
      </main>
    </div>
  );
}
