import { readFileSync } from 'node:fs';
import { render, screen, within } from '@testing-library/react';
import axe from 'axe-core';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { App } from '../src/App.tsx';

// Both shapes are tested whichever one the project chose: the setting (src/navigation.ts) is replaced here.
const setting = vi.hoisted(() => ({ shape: 'side' }));
vi.mock('../src/navigation.ts', () => ({
  get NAVIGATION() {
    return setting.shape;
  },
}));

const ADMIN = { id: 'usr-admin', email: 'admin@example.com', name: 'Sample Administrator', role: 'admin' };

afterEach(() => vi.unstubAllGlobals());

async function renderSignedIn(shape: 'side' | 'top') {
  setting.shape = shape;
  vi.stubGlobal('fetch', vi.fn(async () => new Response(JSON.stringify({ user: ADMIN }))));
  const { container } = render(<App />);
  return { container, navigation: await screen.findByRole('navigation', { name: 'Main' }) };
}

describe.each(['side', 'top'] as const)('with the navigation at the %s', (shape) => {
  it('marks the current section and reads the name, the sections, who is signed in and the actions in that order', async () => {
    const { navigation } = await renderSignedIn(shape);

    expect(navigation.parentElement).toHaveAttribute('data-navigation', shape);
    const current = within(navigation).getByRole('link', { name: 'Home' });
    expect(current).toHaveAttribute('aria-current', 'page');

    const order = [
      within(navigation).getByText('buddy-app'),
      current,
      within(navigation).getByText(ADMIN.name),
      within(screen.getByRole('banner')).getByRole('button', { name: 'Sign out' }),
    ];
    order.slice(1).forEach((node, i) => {
      expect(order[i]!.compareDocumentPosition(node) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    });
  });

  it('has no accessibility violations', async () => {
    const { container } = await renderSignedIn(shape);
    const results = await axe.run(container, { rules: { 'color-contrast': { enabled: false } } });
    expect(results.violations.map((v) => `${v.id}: ${v.help}`)).toEqual([]);
  });
});

// jsdom has no layout, so what tells the shapes apart and keeps them inside a narrow window is read from the styles.
describe('the look of the two shapes', () => {
  const css = readFileSync('src/look.css', 'utf8').replace(/\/\*[\s\S]*?\*\//g, '');
  const rules = [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].map((m) => ({ selector: m[1]!.trim(), body: m[2]! }));
  const rule = (selector: string) => rules.filter((r) => r.selector === selector).map((r) => r.body).join('');

  it.each(['grid-template-columns: 14rem', 'h-screen', 'flex-col flex-nowrap', 'mt-auto', '--nav-foot-art'])(
    'keeps "%s" for the side shape only, so the top one has no column',
    (mark) => {
      const found = rules.filter((r) => /app-|nav-/.test(r.selector) && r.body.includes(mark));
      expect(found.length).toBeGreaterThan(0);
      for (const r of found) expect(r.selector).toContain("[data-navigation='side']");
    },
  );

  it('wraps a long application name and several sections instead of pushing the page sideways', () => {
    expect(rule('.brand')).toContain('wrap-anywhere');
    expect(rule('.brand')).toContain('min-w-0');
    expect(rule('.nav-list')).toContain('flex-wrap');
    expect(rule('.nav-item')).toContain('wrap-anywhere');
  });
});
