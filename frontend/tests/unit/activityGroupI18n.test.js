import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'

const SOURCE = fs.readFileSync(
  path.resolve(import.meta.dirname, '../../src/components/Activities/Activities.vue'),
  'utf8',
)

describe('activity group toggle reads as one translatable sentence', () => {
  it.each([
    'Show {0} changes by {1}',
    'Hide {0} changes by {1}',
    'Show {0} note updates by {1}',
    'Hide {0} note updates by {1}',
  ])('%s is a single msgid with the count and the author', (msgid) => {
    expect(SOURCE).toContain(`__('${msgid}', [`)
  })

  it('no longer glues "Show" + count + "changes from" + name', () => {
    expect(SOURCE).not.toContain("__('changes from')")
    expect(SOURCE).not.toContain("__('note updates from')")
    expect(SOURCE).not.toMatch(/activity\.show_others \? __\('Hide'\) : __\('Show'\)/)
  })
})
