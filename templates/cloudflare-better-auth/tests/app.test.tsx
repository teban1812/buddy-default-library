import { act, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/App.tsx';

const ADMIN = { id: 'usr-admin', email: 'admin@example.com', name: 'Sample Administrator', role: 'admin' };
const READER = { id: 'usr-reader', email: 'reader@example.com', name: 'Sample Reader', role: 'readonly' };

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

// A fake server: GET /api/me answers `me`, sign-in accepts the administrator's sample password,
// and sign-up creates a readonly account.
function fakeServer(me: Response | (() => Response)) {
  return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url === '/api/me') return typeof me === 'function' ? me() : me;
    if (url === '/api/auth/sign-in/email') {
      const body = JSON.parse(String(init?.body)) as { password: string };
      return body.password === 'local-admin-2026'
        ? json({ user: ADMIN })
        : json({ message: 'Invalid email or password' }, 401);
    }
    if (url === '/api/auth/sign-up/email') {
      const body = JSON.parse(String(init?.body)) as { name: string; email: string };
      return json({ user: { id: 'usr-new', name: body.name, email: body.email, role: 'readonly' } });
    }
    if (url === '/api/auth/sign-out') return json({ success: true });
    return json({ error: 'Not found' }, 404);
  });
}

// The same server, except that the sign-in is refused by Better Auth's limiter for this many seconds.
function lockedServer(seconds: number) {
  const server = fakeServer(json({ error: 'Sign in to see this information.' }, 401));
  return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) =>
    String(input) === '/api/auth/sign-in/email'
      ? new Response(JSON.stringify({ message: 'Too many requests. Please try again later.' }), {
          status: 429,
          headers: { 'Content-Type': 'application/json', 'X-Retry-After': String(seconds) },
        })
      : server(input, init),
  );
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  localStorage.clear();
  document.documentElement.classList.remove('dark');
  window.history.replaceState({}, '', '/');
});

describe('the application', () => {
  it('asks to sign in, signs in, shows who you are, and signs out', async () => {
    const fetchMock = fakeServer(json({ error: 'Sign in to see this information.' }, 401));
    vi.stubGlobal('fetch', fetchMock);
    render(<App />);

    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Email'), 'admin@example.com');
    await userEvent.type(screen.getByLabelText('Password'), 'local-admin-2026');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByRole('heading', { name: 'Welcome, Sample Administrator' })).toBeInTheDocument();
    expect(screen.getByText('admin@example.com')).toBeInTheDocument();
    expect(screen.getByText('Can change data')).toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith('/api/auth/sign-out', expect.objectContaining({ method: 'POST' }));
  });

  it('lets a person create an account and signs them in as read-only', async () => {
    vi.stubGlobal('fetch', fakeServer(json({ error: 'Sign in to see this information.' }, 401)));
    render(<App />);

    await userEvent.click(await screen.findByRole('button', { name: 'Need an account? Create one' }));
    expect(screen.getByRole('heading', { name: 'Create account' })).toBeInTheDocument();

    await userEvent.type(screen.getByLabelText('Name'), 'New User');
    await userEvent.type(screen.getByLabelText('Email'), 'new@example.com');
    await userEvent.type(screen.getByLabelText('Password'), 'strong-pass-2026');
    await userEvent.click(screen.getByRole('button', { name: 'Create account' }));

    expect(await screen.findByRole('heading', { name: 'Welcome, New User' })).toBeInTheDocument();
    expect(screen.getByText('Read only')).toBeInTheDocument();
  });

  it('says what is missing next to each empty field and keeps what was typed after a wrong password', async () => {
    vi.stubGlobal('fetch', fakeServer(json({ error: 'Sign in to see this information.' }, 401)));
    render(<App />);

    await userEvent.click(await screen.findByRole('button', { name: 'Sign in' }));
    expect(screen.getByText('Enter your email.')).toBeInTheDocument();
    expect(screen.getByText('Enter your password.')).toBeInTheDocument();

    await userEvent.type(screen.getByLabelText('Email'), 'admin@example.com');
    await userEvent.type(screen.getByLabelText('Password'), 'wrong');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid email or password');
    expect(screen.getByLabelText('Email')).toHaveValue('admin@example.com');
  });

  it('puts focus back on the first field after a sign-in the server refuses or cannot answer, and announces why (CRF-5)', async () => {
    const server = fakeServer(json({ error: 'Sign in to see this information.' }, 401));
    let reachable = true;
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input) === '/api/auth/sign-in/email' && !reachable) throw new TypeError('Failed to fetch');
      return server(input, init);
    }));
    render(<App />);

    await userEvent.type(await screen.findByLabelText('Email'), 'admin@example.com');
    await userEvent.type(screen.getByLabelText('Password'), 'wrong');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Invalid email or password');
    expect(screen.getByLabelText('Email')).toHaveFocus();

    reachable = false;
    await userEvent.click(screen.getByLabelText('Password'));
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText(/The server cannot be reached/)).toBeInTheDocument();
    expect(screen.getByLabelText('Email')).toHaveFocus();
  });

  it('refuses a protected page when signed out and explains why', async () => {
    window.history.replaceState({}, '', '/admin');
    vi.stubGlobal('fetch', fakeServer(json({ error: 'Sign in to see this information.' }, 401)));
    render(<App />);

    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
    expect(screen.getByRole('status')).toHaveTextContent('Sign in to open that page.');
  });

  it('tells a read-only account that it can only read', async () => {
    vi.stubGlobal('fetch', fakeServer(json({ user: READER })));
    render(<App />);
    expect(await screen.findByRole('status')).toHaveTextContent(
      'Your account can read, but not create, change or delete.',
    );
    expect(screen.getByText('Read only')).toBeInTheDocument();
  });

  it('shows what went wrong when the server cannot be reached, and tries again on demand', async () => {
    let calls = 0;
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => {
        calls += 1;
        if (calls === 1) throw new TypeError('Failed to fetch');
        return json({ user: ADMIN });
      }),
    );
    render(<App />);

    expect(await screen.findByRole('alert')).toHaveTextContent('The server cannot be reached.');
    await userEvent.click(screen.getByRole('button', { name: 'Try again' }));
    expect(await screen.findByRole('heading', { name: 'Welcome, Sample Administrator' })).toBeInTheDocument();
  });

  it('frames a signed-in screen with a navigation that marks where you are and a header that names the screen', async () => {
    vi.stubGlobal('fetch', fakeServer(json({ user: ADMIN })));
    render(<App />);

    const navigation = await screen.findByRole('navigation', { name: 'Main' });
    const current = within(navigation).getByRole('link', { name: 'Home' });
    expect(current).toHaveAttribute('aria-current', 'page');
    expect(current.querySelector('svg')).toHaveAttribute('aria-hidden', 'true');
    expect(within(navigation).getByText(ADMIN.name)).toBeInTheDocument();
    const header = screen.getByRole('banner');
    expect(within(header).getByText('Home')).toBeInTheDocument();
    expect(within(header).getByRole('button', { name: 'Sign out' })).toBeInTheDocument();
  });

  it('switches between light and dark and remembers the choice', async () => {
    vi.stubGlobal('fetch', fakeServer(json({ error: 'Sign in to see this information.' }, 401)));
    render(<App />);

    await userEvent.click(await screen.findByRole('button', { name: 'Switch to dark mode' }));
    expect(document.documentElement).toHaveClass('dark');
    expect(localStorage.getItem('theme-mode')).toBe('dark');
    expect(screen.getByRole('button', { name: 'Switch to light mode' })).toBeInTheDocument();
  });

  it('says that every field is required and shows the password rule before anyone fails it', async () => {
    vi.stubGlobal('fetch', fakeServer(json({ error: 'Sign in to see this information.' }, 401)));
    render(<App />);

    expect(await screen.findByText('All fields are required.')).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Need an account? Create one' }));
    const password = screen.getByLabelText('Password');
    expect(screen.getByText('At least 8 characters.')).toBeInTheDocument();
    expect(password).toHaveAccessibleDescription('At least 8 characters.');
    for (const label of ['Name', 'Email', 'Password']) expect(screen.getByLabelText(label)).toBeRequired();
  });

  it('moves focus to the first field in error when the form is sent, and announces the errors', async () => {
    vi.stubGlobal('fetch', fakeServer(json({ error: 'Sign in to see this information.' }, 401)));
    render(<App />);

    await userEvent.click(await screen.findByRole('button', { name: 'Need an account? Create one' }));
    await userEvent.click(screen.getByRole('button', { name: 'Create account' }));
    expect(screen.getByLabelText('Name')).toHaveFocus();
    expect(screen.getByLabelText('Name')).toHaveAccessibleDescription('Enter your name.');
    expect(screen.getAllByRole('alert').map((a) => a.textContent)).toEqual([
      'Enter your name.',
      'Enter your email.',
      'Enter your password.',
    ]);

    await userEvent.type(screen.getByLabelText('Name'), 'New User');
    await userEvent.click(screen.getByRole('button', { name: 'Create account' }));
    expect(screen.getByLabelText('Email')).toHaveFocus();

    await userEvent.type(screen.getByLabelText('Email'), 'new@example.com');
    await userEvent.click(screen.getByRole('button', { name: 'Create account' }));
    expect(screen.getByLabelText('Password')).toHaveFocus();
  });

  it('removes an error as soon as its field holds a valid value', async () => {
    vi.stubGlobal('fetch', fakeServer(json({ error: 'Sign in to see this information.' }, 401)));
    render(<App />);

    await userEvent.click(await screen.findByRole('button', { name: 'Sign in' }));
    const email = screen.getByLabelText('Email');
    expect(email).toHaveAttribute('aria-invalid', 'true');
    expect(screen.getByText('Enter your email.')).toBeInTheDocument();
    await userEvent.type(email, 'a');
    expect(screen.queryByText('Enter your email.')).not.toBeInTheDocument();
    expect(email).toHaveAttribute('aria-invalid', 'false');
    expect(screen.getByText('Enter your password.')).toBeInTheDocument();

    // A password that is still too short keeps its error until it is long enough.
    await userEvent.click(screen.getByRole('button', { name: 'Need an account? Create one' }));
    await userEvent.type(screen.getByLabelText('Password'), 'abc');
    await userEvent.click(screen.getByRole('button', { name: 'Create account' }));
    expect(screen.getByText('Use at least 8 characters for your password.')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Password'), 'defg');
    expect(screen.getByText('Use at least 8 characters for your password.')).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Password'), 'h');
    expect(screen.queryByText('Use at least 8 characters for your password.')).not.toBeInTheDocument();
  });

  it('names each screen in the page title and puts focus on its heading', async () => {
    vi.stubGlobal('fetch', fakeServer(json({ error: 'Sign in to see this information.' }, 401)));
    render(<App />);

    const signIn = await screen.findByRole('heading', { name: 'Sign in' });
    expect(document.title).toBe('Sign in - buddy-app');
    expect(signIn).toHaveFocus();

    await userEvent.click(screen.getByRole('button', { name: 'Need an account? Create one' }));
    expect(document.title).toBe('Create account - buddy-app');
    expect(screen.getByRole('heading', { name: 'Create account' })).toHaveFocus();

    await userEvent.click(screen.getByRole('button', { name: 'Already have an account? Sign in' }));
    await userEvent.type(screen.getByLabelText('Email'), 'admin@example.com');
    await userEvent.type(screen.getByLabelText('Password'), 'local-admin-2026');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    const welcome = await screen.findByRole('heading', { name: 'Welcome, Sample Administrator' });
    expect(document.title).toBe('Welcome - buddy-app');
    expect(welcome).toHaveFocus();

    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toHaveFocus();
    expect(document.title).toBe('Sign in - buddy-app');
  });

  it('names the connection problem screen too', async () => {
    vi.stubGlobal('fetch', vi.fn(async () => { throw new TypeError('Failed to fetch'); }));
    render(<App />);
    expect(await screen.findByRole('heading', { name: 'Connection problem' })).toHaveFocus();
    expect(document.title).toBe('Connection problem - buddy-app');
  });

  // jsdom has no layout, so the guard is on what keeps a long value inside a 375 px page (WCAG 1.4.10, 2.5.8):
  // the identity and the Welcome text may wrap anywhere; the two header buttons never shrink.
  it('lets a very long name and email wrap while the header buttons keep their size', async () => {
    const long = { ...READER, name: 'N'.repeat(75), email: `${'e'.repeat(70)}@example.com` };
    vi.stubGlobal('fetch', fakeServer(json({ user: long })));
    render(<App />);

    expect(await screen.findByRole('heading', { name: `Welcome, ${long.name}` })).toHaveClass('wrap-anywhere');
    expect(screen.getAllByText(long.name)[0].parentElement).toHaveClass('wrap-anywhere', 'min-w-0');
    expect(screen.getByText(long.email).parentElement).toHaveClass('wrap-anywhere');
    expect(screen.getByRole('button', { name: 'Sign out' })).toHaveClass('shrink-0');
    expect(screen.getByRole('button', { name: 'Switch to dark mode' })).toHaveClass('shrink-0');
  });

  it('shows when the wait ends and keeps the button unavailable until then', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    vi.setSystemTime(new Date(2026, 11, 12, 14, 0, 30));
    const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
    const fetchMock = lockedServer(900);
    vi.stubGlobal('fetch', fetchMock);
    render(<App />);

    await user.type(await screen.findByLabelText('Email'), 'admin@example.com');
    await user.type(screen.getByLabelText('Password'), 'wrong');
    await user.click(screen.getByRole('button', { name: 'Sign in' }));

    // 900 seconds from 14:00:30 is 14:15:30, shown as the next whole minute.
    const banner = await screen.findByRole('alert');
    expect(banner).toHaveTextContent(/try again at 2:16\sPM/);
    expect(banner).toHaveTextContent('Too many sign-in attempts from this network.');
    expect(banner).toHaveTextContent('even the right password is refused');
    const button = screen.getByRole('button', { name: 'Sign in' });
    expect(button).toBeDisabled();
    expect(button).toHaveAccessibleDescription(/try again at/);
    const calls = fetchMock.mock.calls.length;
    await user.type(screen.getByLabelText('Password'), '{Enter}');
    expect(fetchMock.mock.calls).toHaveLength(calls);

    await act(() => vi.advanceTimersByTimeAsync(14 * 60_000));
    expect(button).toBeDisabled();
    await act(() => vi.advanceTimersByTimeAsync(2 * 60_000));
    expect(button).toBeEnabled();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('keeps the sign-in unavailable whatever email is typed, since the limit is of the whole address', async () => {
    vi.stubGlobal('fetch', lockedServer(900));
    render(<App />);

    const email = await screen.findByLabelText('Email');
    await userEvent.type(email, 'reader@example.com');
    await userEvent.type(screen.getByLabelText('Password'), 'wrong');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    await screen.findByRole('alert');

    await userEvent.clear(email);
    await userEvent.type(email, 'admin@example.com');
    expect(screen.getByRole('alert')).toHaveTextContent(/try again at/);
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeDisabled();
    // The limit held here is the sign-in's: the create-account form is not held by it.
    await userEvent.click(screen.getByRole('button', { name: 'Need an account? Create one' }));
    expect(screen.getByRole('button', { name: 'Create account' })).toBeEnabled();
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
  });

  it('says who to ask when a password is forgotten, and offers no way that sends an email', async () => {
    vi.stubGlobal('fetch', fakeServer(json({ error: 'Sign in to see this information.' }, 401)));
    render(<App />);

    expect(await screen.findByText('Forgot your password? Ask your administrator.')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /password/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /password/i })).not.toBeInTheDocument();
  });

  it('says on the sign-up screen that a new account may not give access to work until someone grants it', async () => {
    vi.stubGlobal('fetch', fakeServer(json({ error: 'Sign in to see this information.' }, 401)));
    render(<App />);
    const notice = 'A new account may not give you access to your work until your administrator grants it.';

    await screen.findByRole('heading', { name: 'Sign in' });
    expect(screen.queryByText(notice)).not.toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Need an account? Create one' }));
    expect(screen.getByText(notice)).toBeInTheDocument();
  });
});

