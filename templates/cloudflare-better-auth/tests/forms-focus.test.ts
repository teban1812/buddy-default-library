/// <reference types="node" />
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

// CRF-5: after a failed submit the focus moves to the first field with a problem. A test cannot know what a form
// should do, so this one holds the minimum: every screen file that holds a form also moves focus by code. The
// behaviour itself is tried in that form's own test (see the sign-in's, in app.test.tsx); a new form needs its own.
function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? sources(join(dir, entry.name)) : entry.name.endsWith('.tsx') ? [join(dir, entry.name)] : [],
  );
}

describe('forms and focus (CRF-5)', () => {
  it('every file with a form moves focus to a field or control when it fails', () => {
    const withoutFocus = sources('src').filter((file) => {
      const text = readFileSync(file, 'utf8');
      return /<form[\s>]/.test(text) && !/\.focus\(\)/.test(text);
    });
    expect(withoutFocus).toEqual([]);
  });
});
