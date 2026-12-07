import { describe, expect, it } from 'vitest'
import { join } from 'node:path'
import {
  iconlessButtons,
  scanRoot,
  vueFiles,
} from '../helpers/buttonIconScan.js'

// Rule 14: every <Button> that shows a caption shows an icon too (icon / iconLeft / iconRight prop or a
// #prefix / #suffix slot). Icon-only buttons have no caption and need nothing. The caption-less icon of a
// button built at runtime (Form Script / formDialog actions) comes from utils/buttonIcons.js.

const FRONTEND = join(import.meta.dirname, '../..')
const CRM_SRC = join(FRONTEND, 'src')
// A button that may stay without an icon, one line of reason each: 'path/File.vue:<label>' -> reason.
// The list is empty and its length is pinned: a new entry means this test (and the rule) was argued away.
const DOCUMENTED_EXCEPTIONS = {}
const MAX_EXCEPTIONS = 0

function offendersOf(root) {
  return scanRoot(root).filter(
    (line) =>
      !Object.keys(DOCUMENTED_EXCEPTIONS).some((key) => line.startsWith(key)),
  )
}

describe('every captioned <Button> has an icon (rule 14)', () => {
  it('scans the CRM source tree', () => {
    expect(vueFiles(CRM_SRC).length).toBeGreaterThan(150)
  })

  it('has no icon-less captioned Button in the CRM source', () => {
    expect(offendersOf(CRM_SRC)).toEqual([])
  })

  it('the allowlist of documented exceptions stays empty', () => {
    expect(Object.keys(DOCUMENTED_EXCEPTIONS).length).toBeLessThanOrEqual(
      MAX_EXCEPTIONS,
    )
    for (const reason of Object.values(DOCUMENTED_EXCEPTIONS)) {
      expect(reason.trim().length).toBeGreaterThan(10)
    }
  })
})

describe('the scanner itself', () => {
  const sfc = (template) => `<template>${template}</template>`
  const count = (template) => iconlessButtons(sfc(template)).length

  it('flags a label prop, a bound label and slot text without an icon', () => {
    expect(count('<div><Button label="Save" /></div>')).toBe(1)
    expect(count(`<div><Button :label="__('Save')" /></div>`)).toBe(1)
    expect(count('<div><Button>Save</Button></div>')).toBe(1)
    expect(count(`<div><Button>{{ __('Save') }}</Button></div>`)).toBe(1)
  })

  it('accepts icon, iconLeft, iconRight (any spelling) and icon slots', () => {
    for (const attr of [
      'icon="lucide-x"',
      ':icon="x"',
      'iconLeft="lucide-x"',
      'icon-left="lucide-x"',
      ':iconLeft="x"',
      'iconRight="lucide-x"',
      ':icon-right="x"',
    ]) {
      expect(count(`<Button label="A" ${attr} />`)).toBe(0)
    }
    expect(
      count('<Button label="A"><template #prefix><X /></template></Button>'),
    ).toBe(0)
    expect(
      count('<Button label="A"><template #suffix><X /></template></Button>'),
    ).toBe(0)
    expect(count('<Button><LucideIcon /> Save</Button>')).toBe(0)
  })

  it('ignores icon-only and empty-label buttons', () => {
    expect(count('<Button icon="lucide-x" />')).toBe(0)
    expect(count('<Button label="" />')).toBe(0)
    expect(count(`<Button :label="''" />`)).toBe(0)
    expect(count('<Button><template #icon><X /></template></Button>')).toBe(0)
  })

  it('finds nested buttons and reports a line number', () => {
    const found = iconlessButtons(
      `<script setup>\nconst a = 1\n</script>\n<template>\n  <div>\n    <Dropdown>\n      <Button label="Go" />\n    </Dropdown>\n  </div>\n</template>`,
    )
    expect(found).toHaveLength(1)
    expect(found[0].line).toBe(7)
  })

  it('does not look at other components or native buttons', () => {
    expect(count('<button>Save</button><FormControl label="x" />')).toBe(0)
  })
})
