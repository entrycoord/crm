import { describe, expect, it } from 'vitest'
import { readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { vueFiles } from '../helpers/buttonIconScan.js'

// frappe-ui's own ListSelectBanner (experimental) hard-codes "Select all" (no icon) and
// "N rows selected" (English). The CRM lists must use the local wrapper, which routes the strings
// through __() and gives the button an icon (rules 14 and 15).

const SRC = join(import.meta.dirname, '../../src')
const WRAPPER = 'components/ListViews/ListSelectBanner.vue'

describe('the list selection banner', () => {
  const files = vueFiles(SRC)
  const read = (file) => readFileSync(file, 'utf8')
  const rel = (file) => relative(SRC, file)

  it('only the wrapper imports the frappe-ui banner', () => {
    const offenders = files
      .filter((file) =>
        /ListSelectBanner[^'\n]*from\s+'frappe-ui/.test(read(file)),
      )
      .map(rel)
    expect(offenders).toEqual([WRAPPER])
  })

  it('every list that shows a banner uses the wrapper', () => {
    const users = files.filter((file) =>
      /<ListSelectBanner[\s>]/.test(read(file)),
    )
    expect(users.length).toBeGreaterThan(5)
    for (const file of users.filter((f) => rel(f) !== WRAPPER)) {
      expect(read(file), rel(file)).toContain(
        `import ListSelectBanner from '@/${WRAPPER}'`,
      )
    }
  })

  it('the wrapper translates both strings and gives "Select all" an icon', () => {
    const source = read(join(SRC, WRAPPER))
    expect(source).toContain(`__('Select all')`)
    expect(source).toContain(`__('1 row selected')`)
    expect(source).toContain(`__('{0} rows selected'`)
    expect(source).toMatch(/<Button\s+iconLeft="lucide-check-check"/)
  })
})
