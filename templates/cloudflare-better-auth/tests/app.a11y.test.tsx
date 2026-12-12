import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import axe from 'axe-core';
import { afterEach, expect, test, vi } from 'vitest';
import { App } from '../src/App.tsx';

// The automated half of DSN-1 (contrast) and DSN-2 (keyboard): axe runs over each rendered screen and any
// violation fails the build. jsdom has no layout engine and cannot compute colours, so axe's colour-contrast
// rule cannot run here and is turned off: contrast (DSN-1) is checked by the reviewer, on the screen.
afterEach(() => {
  vi.unstubAllGlobals();
  document.documentElement.classList.remove('dark');
});

async function violations(me: unknown, status: number, waitFor: string, afterRender?: () => Promise<void>) {
  vi.stubGlobal('fetch', vi.fn().mockResolvedValue(new Response(JSON.stringify(me), { status })));
  const { container } = render(<App />);
  await screen.findByRole('heading', { name: waitFor });
  if (afterRender) await afterRender();
  const results = await axe.run(container, { rules: { 'color-contrast': { enabled: false } } });
  return results.violations.map((v) => `${v.id}: ${v.help} (${v.nodes.length})`);
}

const user = { id: 'usr-reader', email: 'reader@example.com', name: 'Sample Reader', role: 'readonly' };

for (const mode of ['light', 'dark']) {
  test(`the sign-in screen has no accessibility violations in ${mode} mode`, async () => {
    if (mode === 'dark') document.documentElement.classList.add('dark');
    expect(await violations({ error: 'Sign in to see this information.' }, 401, 'Sign in')).toEqual([]);
  });

  test(`the create-account screen has no accessibility violations in ${mode} mode`, async () => {
    if (mode === 'dark') document.documentElement.classList.add('dark');
    expect(
      await violations({ error: 'Sign in to see this information.' }, 401, 'Sign in', async () => {
        await userEvent.click(screen.getByRole('button', { name: 'Need an account? Create one' }));
        await screen.findByRole('heading', { name: 'Create account' });
      }),
    ).toEqual([]);
  });

  test(`the locked-out sign-in has no accessibility violations in ${mode} mode`, async () => {
    if (mode === 'dark') document.documentElement.classList.add('dark');
    vi.stubGlobal('fetch', vi.fn(async (input: RequestInfo | URL) =>
      String(input) === '/api/me'
        ? new Response('{}', { status: 401 })
        : new Response('{}', { status: 429, headers: { 'X-Retry-After': '900' } }),
    ));
    const { container } = render(<App />);
    await userEvent.type(await screen.findByLabelText('Email'), 'reader@example.com');
    await userEvent.type(screen.getByLabelText('Password'), 'wrong');
    await userEvent.click(screen.getByRole('button', { name: 'Sign in' }));
    await screen.findByRole('alert');
    const results = await axe.run(container, { rules: { 'color-contrast': { enabled: false } } });
    expect(results.violations).toEqual([]);
  });

  test(`the signed-in shell has no accessibility violations in ${mode} mode`, async () => {
    if (mode === 'dark') document.documentElement.classList.add('dark');
    expect(await violations({ user }, 200, 'Welcome, Sample Reader')).toEqual([]);
  });
}
