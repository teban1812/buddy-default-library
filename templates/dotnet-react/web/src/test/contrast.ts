// WCAG 2.x contrast for the theme's colours (DSN-1). jsdom computes no colours, so the tokens of
// src/theme.css are read as text and measured here: oklch -> linear sRGB -> relative luminance.
export interface Rgba {
  r: number; // linear sRGB, 0..1
  g: number;
  b: number;
  a: number;
}

export function parseOklch(value: string): Rgba {
  // The library's themes also write their colours as #rrggbb (or #rrggbbaa).
  const hex = /^#([0-9a-f]{6})([0-9a-f]{2})?$/i.exec(value.trim());
  if (hex) {
    const [r, g, b] = [0, 2, 4].map((i) => decode(parseInt(hex[1].slice(i, i + 2), 16) / 255));
    return { r, g, b, a: hex[2] ? parseInt(hex[2], 16) / 255 : 1 };
  }
  const match = /^oklch\(\s*([\d.]+)\s+([\d.]+)\s+([\d.]+)(?:\s*\/\s*([\d.]+)(%?))?\s*\)$/.exec(value.trim());
  if (!match) throw new Error(`Not a colour this test reads (oklch or hex): ${value}`);
  const [L, C, H] = [Number(match[1]), Number(match[2]), (Number(match[3]) * Math.PI) / 180];
  const a = match[4] === undefined ? 1 : match[5] ? Number(match[4]) / 100 : Number(match[4]);
  const A = C * Math.cos(H);
  const B = C * Math.sin(H);
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3;
  const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3;
  const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3;
  const clamp = (x: number) => Math.min(1, Math.max(0, x));
  return {
    r: clamp(4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s),
    g: clamp(-1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s),
    b: clamp(-0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s),
    a,
  };
}

const encode = (x: number) => (x <= 0.0031308 ? 12.92 * x : 1.055 * x ** (1 / 2.4) - 0.055);
const decode = (x: number) => (x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4);

// A translucent colour as it looks over an opaque one: browsers blend the encoded (gamma) sRGB values.
export function over(top: Rgba, bottom: Rgba): Rgba {
  const mix = (t: number, b: number) => decode(encode(t) * top.a + encode(b) * (1 - top.a));
  return { r: mix(top.r, bottom.r), g: mix(top.g, bottom.g), b: mix(top.b, bottom.b), a: 1 };
}

function luminance(c: Rgba): number {
  return 0.2126 * c.r + 0.7152 * c.g + 0.0722 * c.b;
}

export function contrast(foreground: Rgba, background: Rgba): number {
  const fg = over(foreground, background);
  const [hi, lo] = [luminance(fg), luminance(background)].sort((x, y) => y - x);
  return (hi + 0.05) / (lo + 0.05);
}

// The variables of one block of src/theme.css (":root" or ".dark").
export function themeBlock(css: string, selector: ':root' | '.dark'): Record<string, string> {
  const start = css.indexOf(`${selector} {`);
  const body = css.slice(css.indexOf('{', start) + 1, css.indexOf('}', start));
  const vars: Record<string, string> = {};
  for (const [, name, value] of body.matchAll(/--([\w-]+):\s*([^;]+);/g)) vars[name] = value;
  return vars;
}
