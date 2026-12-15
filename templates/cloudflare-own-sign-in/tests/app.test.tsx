import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/App.tsx';

const ADMIN = { id: 'usr-admin', email: 'admin@example.com', name: 'Sample Administrator', role: 'admin' };
const READER = { id: 'usr-reader', email: 'reader@example.com', name: 'Sample Reader', role: 'readonly' };

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
}

// A fake server: GET /api/auth/me answers `me`, the sign-in accepts the administrator's sample password.
function fakeServer(me: Response | (() => Response)) {
  return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    if (url === '/api/auth/me') return typeof me === 'function' ? me() : me;
    if (url === '/api/auth/login') {
      const body = JSON.parse(String(init?.body)) as { password: string };
      return body.password === 'local-admin-2026' ? json({ user: ADMIN }) : json({ error: 'The email or the password is not correct.' }, 401);
    }
    if (url === '/api/auth/logout') return json({ ok: true });
    return json({ error: 'Not found' }, 404);
  });
}

// The same server, except that the sign-in answers that it is locked for this many seconds.
function lockedServer(seconds: number) {
  const server = fakeServer(json({ error: 'There is no active session.' }, 401));
  return vi.fn(async (input: RequestInfo | URL, init?: RequestInit) =>
    String(input) === '/api/auth/login'
      ? new Response(JSON.stringify({ error: 'Too many failed sign-ins. Try again later.', retryAfter: seconds }), {
          status: 429,
          headers: { 'Content-Type': 'application/json', 'Retry-After': String(seconds) },
        })
      : server(input, init),
  );
}

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  localStorage.clear();
  document.documentElement.classList.remove('dark');
});

describe('the application', () => {
  it('asks to sign in, signs in, and signs out', async () => {
    const fetchMock = fakeServer(json({ error: 'There is no active session.' }, 401));
    vi.stubGlobal('fetch', fetchMock);
    render(<App />);

    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
    await userEvent.type(screen.getByLabelText('Email'), 'admin@example.com');
    await userEvent.type(screen.getByLabelText('Password'), 'local-admin-2026');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));

    expect(await screen.findByRole('heading', { name: 'Welcome, Sample Administrator' })).toBeInTheDocument();
    expect(screen.getByText('Can change data')).toBeInTheDocument();
    expect(screen.queryByRole('status')).not.toBeInTheDocument();

    await userEvent.click(screen.getByRole('button', { name: 'Sign out' }));
    expect(await screen.findByRole('heading', { name: 'Sign in' })).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith('/api/auth/logout', expect.objectContaining({ method: 'POST' }));
  });

  it('says what is missing next to each empty field and keeps what was typed after a wrong password', async () => {
    vi.stubGlobal('fetch', fakeServer(json({ error: 'There is no active session.' }, 401)));
    render(<App />);

    await userEvent.click(await screen.findByRole('button', { name: 'Sign in' }));
    expect(screen.getByText('Enter your email.')).toBeInTheDocument();
    expect(screen.getByText('Enter your password.')).toBeInTheDocument();

    await userEvent.type(screen.getByLabelText('Email'), 'admin@example.com');
    await userEvent.type(screen.getByLabelText('Password'), 'wrong');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('The email or the password is not correct.');
    expect(screen.getByLabelText('Email')).toHaveValue('admin@example.com');
  });

  it('puts focus back on the first field after a sign-in the server refuses or cannot answer, and announces why (CRF-5)', async () => {
    const server = fakeServer(json({ error: 'Sign in to see this information.' }, 401));
    let reachable = true;
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      if (String(input) === '/api/auth/login' && !reachable) throw new TypeError('Failed to fetch');
      return server(input, init);
    }));
    render(<App />);

    await userEvent.type(await screen.findByLabelText('Email'), 'admin@example.com');
    await userEvent.type(screen.getByLabelText('Password'), 'wrong');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByRole('alert')).toHaveTextContent('The email or the password is not correct.');
    expect(screen.getByLabelText('Email')).toHaveFocus();

    reachable = false;
    await userEvent.click(screen.getByLabelText('Password'));
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(await screen.findByText(/The server cannot be reached/)).toBeInTheDocument();
    expect(screen.getByLabelText('Email')).toHaveFocus();
  });

  it('tells a read-only account that it can only read', async () => {
    vi.stubGlobal('fetch', fakeServer(json({ user: READER })));
    render(<App />);
    expect(await screen.findByRole('status')).toHaveTextContent('Your account can read, but not create, change or delete.');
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
    vi.stubGlobal('fetch', fakeServer(json({ error: 'There is no active session.' }, 401)));
    render(<App />);

    await userEvent.click(await screen.findByRole('button', { name: 'Switch to dark mode' }));
    expect(document.documentElement).toHaveClass('dark');
    expect(localStorage.getItem('theme-mode')).toBe('dark');
    expect(screen.getByRole('button', { name: 'Switch to light mode' })).toBeInTheDocument();
  });

  it('says that every field is required', async () => {
    vi.stubGlobal('fetch', fakeServer(json({ error: 'There is no active session.' }, 401)));
    render(<App />);

    expect(await screen.findByText('All fields are required.')).toBeInTheDocument();
    for (const label of ['Email', 'Password']) expect(screen.getByLabelText(label)).toBeRequired();
  });

  it('moves focus to the first field in error when the form is sent, and announces the errors', async () => {
    vi.stubGlobal('fetch', fakeServer(json({ error: 'There is no active session.' }, 401)));
    render(<App />);

    await userEvent.click(await screen.findByRole('button', { name: 'Sign in' }));
    expect(screen.getByLabelText('Email')).toHaveFocus();
    expect(screen.getByLabelText('Email')).toHaveAccessibleDescription('Enter your email.');
    expect(screen.getAllByRole('alert').map((a) => a.textContent)).toEqual(['Enter your email.', 'Enter your password.']);

    await userEvent.type(screen.getByLabelText('Email'), 'admin@example.com');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(screen.getByLabelText('Password')).toHaveFocus();
  });

  it('removes an error as soon as its field holds a valid value', async () => {
    vi.stubGlobal('fetch', fakeServer(json({ error: 'There is no active session.' }, 401)));
    render(<App />);

    await userEvent.click(await screen.findByRole('button', { name: 'Sign in' }));
    const email = screen.getByLabelText('Email');
    expect(email).toHaveAttribute('aria-invalid', 'true');
    await userEvent.type(email, 'a');
    expect(screen.queryByText('Enter your email.')).not.toBeInTheDocument();
    expect(email).toHaveAttribute('aria-invalid', 'false');
    expect(screen.getByText('Enter your password.')).toBeInTheDocument();
  });

  it('limits the email to an address length and says so when it is longer', async () => {
    const fetchMock = fakeServer(json({ error: 'There is no active session.' }, 401));
    vi.stubGlobal('fetch', fetchMock);
    render(<App />);

    const email = await screen.findByLabelText('Email');
    expect(email).toHaveAttribute('maxlength', '254');
    expect(screen.getByLabelText('Password')).toHaveAttribute('maxlength', '1024');
    // The field refuses typing past the limit; a value set by other means is refused with its own message.
    fireEvent.change(email, { target: { value: `${'e'.repeat(250)}@example.com` } });
    await userEvent.type(screen.getByLabelText('Password'), 'x');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    expect(screen.getByText('The email is too long: use at most 254 characters.')).toBeInTheDocument();
    expect(email).toHaveFocus();
    expect(fetchMock).not.toHaveBeenCalledWith('/api/auth/login', expect.anything());
  });

  it('names each screen in the page title and puts focus on its heading', async () => {
    vi.stubGlobal('fetch', fakeServer(json({ error: 'There is no active session.' }, 401)));
    render(<App />);

    const signIn = await screen.findByRole('heading', { name: 'Sign in' });
    expect(document.title).toBe('Sign in - buddy-app');
    expect(signIn).toHaveFocus();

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
  // the identity and the Welcome text may wrap anywhere; the two header buttons never shrink; the header
  // shares the content's container, so both start at the same edge.
  it('lets a very long name wrap while the header buttons keep their size and the header lines up with the content', async () => {
    const long = { ...READER, name: 'N'.repeat(90) };
    vi.stubGlobal('fetch', fakeServer(json({ user: long })));
    render(<App />);

    expect(await screen.findByRole('heading', { name: `Welcome, ${long.name}` })).toHaveClass('wrap-anywhere');
    expect(screen.getAllByText(long.name)[0].parentElement).toHaveClass('wrap-anywhere', 'min-w-0');
    expect(screen.getByRole('button', { name: 'Sign out' })).toHaveClass('shrink-0');
    expect(screen.getByRole('button', { name: 'Switch to dark mode' })).toHaveClass('shrink-0');
    const container = screen.getByRole('banner').firstElementChild;
    expect(container).toHaveClass('max-w-5xl', 'mx-auto');
    expect(screen.getByRole('main')).toHaveClass('max-w-5xl', 'mx-auto');
  });

  it('shows when a lockout ends and keeps the button unavailable until then', async () => {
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

  it('lets another person of the same computer sign in while one email is locked out', async () => {
    vi.stubGlobal('fetch', lockedServer(900));
    render(<App />);

    const email = await screen.findByLabelText('Email');
    await userEvent.type(email, 'reader@example.com');
    await userEvent.type(screen.getByLabelText('Password'), 'wrong');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    await screen.findByRole('alert');

    await userEvent.clear(email);
    await userEvent.type(email, 'admin@example.com');
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    // The locked email is the same one whatever its capitals.
    await userEvent.clear(email);
    await userEvent.type(email, 'Reader@Example.com');
    expect(screen.getByRole('button', { name: 'Sign in' })).toBeDisabled();
  });

  it('says who to ask when a password is forgotten, and offers no way that sends an email', async () => {
    const fetchMock = fakeServer(json({ error: 'There is no active session.' }, 401));
    vi.stubGlobal('fetch', fetchMock);
    render(<App />);

    expect(await screen.findByText('Forgot your password? Ask your administrator.')).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /password/i })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /password/i })).not.toBeInTheDocument();
  });
});

