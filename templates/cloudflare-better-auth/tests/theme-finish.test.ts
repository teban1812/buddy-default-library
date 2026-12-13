import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// A theme says more than colour through its finishing variables (letter, corners, depth, page and header, the current
// item, buttons). The look reads each one under the name and with the fallback of Buddy's theme sample page, so a theme
// pasted over src/theme.css looks here as it did there, and one that sets none of them keeps a plain look.
const packed = (text: string) => text.replace(/[\s_]/g, '');
const look = packed(
  ['src/look.css', 'src/index.css']
    .map((file) => readFileSync(file, 'utf8'))
    .join('\n'),
);

const FINISH: [name: string, fallback: string][] = [
  ['text-size', '0.875rem'],
  ['page-background', 'var(--background)'],
  ['font-heading', 'var(--font-sans,system-ui,sans-serif)'],
  ['heading-size', '17px'],
  ['subheading-size', '15px'],
  ['heading-weight', '700'],
  ['heading-tracking', 'normal'],
  ['control-height', '2.25rem'],
  ['control-radius', 'var(--radius,0.5rem)'],
  ['control-padding', '0.75rem'],
  ['button-background', 'var(--background)'],
  ['button-shadow', 'none'],
  ['button-weight', '400'],
  ['button-hover-background', 'var(--accent)'],
  ['primary-background', 'var(--primary)'],
  ['primary-shadow', 'var(--button-shadow,none)'],
  ['control-transition', 'none'],
  ['focus-outline', '3pxsolidvar(--ring)'],
  ['focus-offset', '1px'],
  ['nav-background', 'var(--sidebar,var(--card))'],
  ['nav-foot-art', 'none'],
  ['mark-radius', 'calc(var(--radius,0.5rem)*0.75)'],
  ['item-radius', 'var(--radius,0.5rem)'],
  ['current-background', 'var(--sidebar-primary,var(--primary))'],
  ['current-foreground', 'var(--sidebar-primary-foreground,var(--primary-foreground))'],
  ['current-shadow', 'none'],
  ['current-weight', '600'],
  ['current-icon', 'currentColor'],
  ['header-background', 'transparent'],
  ['header-backdrop', 'none'],
  ['header-border', 'var(--border)'],
  ['header-shadow', 'none'],
  ['card-background', 'var(--card)'],
  ['card-border', 'var(--border)'],
  ['card-radius', 'var(--radius,0.5rem)'],
  ['card-shadow', 'var(--shadow-card)'],
  ['field-background', 'var(--background)'],
  ['field-shadow', 'none'],
];

describe('the finish of the theme', () => {
  it.each(FINISH)('reads --%s, falling back to %s', (name, fallback) => {
    expect(look).toContain(`var(--${name},${fallback})`);
  });

  it('keeps the sample page\'s soft shadow for a card of a theme that names none', () => {
    expect(look).toContain('--shadow-card:02px8pxrgb(000/0.07)');
  });

  // The page's background is the theme's: a frame that painted its own flat colour over it would hide it.
  it('lets the page background show behind the frame', () => {
    const css = readFileSync('src/look.css', 'utf8');
    for (const frame of ['app-shell', 'screen-center']) {
      const rules = [...css.matchAll(new RegExp(`\\.${frame}\\s*\\{[^}]*\\}`, 'g'))].map((m) => m[0]);
      expect(rules.join('')).not.toContain('bg-background');
    }
  });

  // The header stays on top of what scrolls and a theme may paint it half transparent: an opaque colour sits under it.
  it('paints the theme\'s header over an opaque one, so the text scrolled under it does not show through', () => {
    expect(look).toMatch(/\.app-bar\{[^}]*background:var\(--background\);/);
    expect(look).toMatch(/\.app-bar::before\{[^}]*background:var\(--header-background,transparent\);/);
  });

});
