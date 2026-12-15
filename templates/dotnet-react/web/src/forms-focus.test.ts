/// <reference types="node" />
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'

// CRF-5: after a failed submit the focus moves to the first field with a problem. This page has no form yet, so the
// test holds nothing today; it fails the day a screen file gets a form and no code that moves focus. A test cannot
// know what a form should do: that form's own test must try the behaviour (submit it with an error, see where the
// cursor lands).
function sources(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) =>
    entry.isDirectory() ? sources(join(dir, entry.name)) : entry.name.endsWith('.tsx') ? [join(dir, entry.name)] : [],
  )
}

describe('forms and focus (CRF-5)', () => {
  it('every file with a form moves focus to a field or control when it fails', () => {
    const withoutFocus = sources('src').filter((file) => {
      const text = readFileSync(file, 'utf8')
      return /<form[\s>]/.test(text) && !/\.focus\(\)/.test(text)
    })
    expect(withoutFocus).toEqual([])
  })
})
