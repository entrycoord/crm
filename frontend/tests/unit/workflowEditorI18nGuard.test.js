import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'

// Rule: nothing the Automation Flow editor shows may reach a Select as a bare English string.
// Options are `{ label: __(x), value: x }` (the stored value stays the identifier).
const DIR = path.resolve(
  import.meta.dirname,
  '../../src/components/Settings/WorkflowAutomations',
)
const files = fs
  .readdirSync(DIR)
  .filter((file) => /\.(vue|js)$/.test(file))
  .map((file) => [file, fs.readFileSync(path.join(DIR, file), 'utf8')])

describe('Automation Flow editor shows no untranslated option strings', () => {
  it.each(files)(
    '%s: no inline array of bare strings as :options',
    (file, source) => {
      const inline = source.match(/:options="\[\s*['"][^\]]*\]"/g) || []
      expect(inline).toEqual([])
    },
  )

  it.each(files)(
    '%s: no options constant that is a bare string array',
    (file, source) => {
      const constants =
        source.match(
          /const \w*(?:Options|Units)\s*=\s*\[\s*['"][^\]]*\](?!\s*\.map)/g,
        ) || []
      expect(constants).toEqual([])
    },
  )

  it('the guard sees the files it is meant to guard', () => {
    expect(files.length).toBeGreaterThan(20)
    expect(files.map(([file]) => file)).toContain('WorkflowStepEditor.vue')
  })

  it('the guard catches the old patterns', () => {
    const inline = /:options="\[\s*['"][^\]]*\]"/
    const constant =
      /const \w*(?:Options|Units)\s*=\s*\[\s*['"][^\]]*\](?!\s*\.map)/
    expect(`<FormControl :options="['Before', 'After']" />`).toMatch(inline)
    expect(`const waitUnits = ['Seconds', 'Minutes']`).toMatch(constant)
    expect(`const runAsOptions = ['Triggering User']`).toMatch(constant)
    expect(
      `const runAsOptions = ['Triggering User'].map((v) => v)`,
    ).not.toMatch(constant)
  })
})
