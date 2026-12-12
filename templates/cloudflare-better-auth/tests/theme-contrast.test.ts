import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { contrast, over, parseOklch, themeBlock } from './helpers/contrast.ts';

// DSN-1 (non-text half): a field's border, the focus ring and the outlined buttons' borders reach 3:1 against
// the surfaces they sit on, in light and in dark mode (WCAG 1.4.11). jsdom computes no colours, so this reads
// the tokens of src/theme.css and measures them. A new theme pasted over theme.css is held to the same numbers.
const css = readFileSync('src/theme.css', 'utf8');
const light = themeBlock(css, ':root');
const themes = { light, dark: { ...light, ...themeBlock(css, '.dark') } };

// The surfaces: the page, the card a form sits in, the header (sidebar) where the outlined buttons sit.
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
