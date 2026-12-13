import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { contrast, over, parseOklch, themeBlock } from './helpers/contrast.ts';

// DSN-1 (non-text half): a field's border, the focus ring and the outlined buttons' borders reach 3:1 against
// the surfaces they sit on, in light and in dark mode (WCAG 1.4.11). jsdom computes no colours, so this reads
// the tokens of src/theme.css and measures them. A new theme pasted over theme.css is held to the same numbers.
const css = readFileSync('src/theme.css', 'utf8');
const light = themeBlock(css, ':root');
const themes = { light, dark: { ...light, ...themeBlock(css, '.dark') } };

// The surfaces: the page, the card a form and the header bar sit on, the side navigation.
const surfaces = ['background', 'card', 'sidebar'];

for (const [mode, tokens] of Object.entries(themes)) {
  describe(`${mode} theme`, () => {
    for (const token of ['input', 'ring']) {
      for (const surface of surfaces) {
        it(`--${token} reaches 3:1 on --${surface}`, () => {
          const base = parseOklch(tokens[surface]);
          const ratio = contrast(over(parseOklch(tokens[token]), base), base);
          expect(ratio, `--${token} on --${surface}: ${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(3);
        });
      }
    }
  });
}

describe('the measurement', () => {
  it('gives 21:1 for black on white and 1:1 for a colour on itself', () => {
    const white = parseOklch('oklch(1 0 0)');
    expect(contrast(parseOklch('oklch(0 0 0)'), white)).toBeCloseTo(21, 1);
    expect(contrast(white, white)).toBeCloseTo(1, 5);
  });

  it('blends a translucent colour over its surface as a browser does', () => {
    // 15 % white over the dark card was measured at 1.58:1 in a browser.
    const card = parseOklch('oklch(0.205 0 0)');
    expect(contrast(over(parseOklch('oklch(1 0 0 / 15%)'), card), card)).toBeCloseTo(1.58, 1);
  });
});

describe('the colours a library theme writes', () => {
  it('reads a hex colour as well as oklch', () => {
    expect(contrast(parseOklch('#000000'), parseOklch('#ffffff'))).toBeCloseTo(21, 1);
  });
});

// Replacing src/theme.css repaints every screen, so nothing else writes a colour. Shadows are the one exception:
// they are black at low opacity in every theme.
describe('the look', () => {
  const files = ['src/look.css', ...readdirSync('src/components').map((name) => `src/components/${name}`)];
  const literal = /#[0-9a-f]{3,8}\b|\b(?:rgba?|hsla?|oklch|oklab|lab|lch)\(|-(?:white|black|(?:slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose)-\d{2,3})\b/i;

  it.each(files)('%s takes its colours from the theme', (file) => {
    const lines = readFileSync(file, 'utf8')
      .split('\n')
      .filter((line) => !line.trim().startsWith('--shadow-'));
    expect(lines.filter((line) => literal.test(line))).toEqual([]);
  });
});

// The keyboard walks the page in the order of the document: the navigation, then the header. A narrow window draws them
// in that order too (WCAG 2.4.3); at the side the navigation is still first, read from left to right.
describe('the narrow layout', () => {
  it('draws the navigation above the header, as the keyboard reaches them', () => {
    const areas = readFileSync('src/look.css', 'utf8').match(/grid-template-areas:\s*'side'\s*'header'\s*'main'/);
    expect(areas).not.toBeNull();
  });
});

// The side navigation draws its focus outline with its own ring colour (src/look.css).
describe('the focus outline in the side navigation', () => {
  for (const [mode, tokens] of Object.entries(themes)) {
    it(`--sidebar-ring reaches 3:1 on --sidebar in ${mode}`, () => {
      const surface = parseOklch(tokens.sidebar);
      const ratio = contrast(over(parseOklch(tokens['sidebar-ring']), surface), surface);
      expect(ratio, `--sidebar-ring on --sidebar: ${ratio.toFixed(2)}:1`).toBeGreaterThanOrEqual(3);
    });
  }
});
