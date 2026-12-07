import { describe, expect, it } from 'vitest'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import {
  foreignFrappeUiImports,
  rawControls,
  scanExtensionRoot,
} from '../helpers/extensionSourceScan.js'

// Source guard for the Settings pages that other apps load into the CRM
// (src/extensions/README.md). The pages of platform_customize live in
// platform_customize/frontend/src/crm_settings_pages; the test skips when that package
// does not sit next to this app (a standalone CRM checkout). No allowlist.
const EXTENSION_ROOTS = [
  join(
    import.meta.dirname,
    '../../../../platform_customize/frontend/src/crm_settings_pages',
  ),
]

describe('extension page sources follow the contract', () => {
  it.each(EXTENSION_ROOTS)(
    '%s has no raw controls and no foreign frappe-ui import',
    (root) => {
      if (!existsSync(root)) return
      expect(scanExtensionRoot(root)).toEqual([])
    },
  )
})

describe('the scanner itself', () => {
  const sfc = (template) => `<template>${template}</template>`

  it('finds raw controls, but not file pickers or host components', () => {
    const found = rawControls(
      sfc(`<div>
  <input v-model="a" />
  <select v-model="b"></select>
  <textarea></textarea>
  <input type="file" />
  <Link doctype="Role" />
  <FormControl type="text" />
</div>`),
    )
    expect(found.map((f) => f.tag)).toEqual(['input', 'select', 'textarea'])
    expect(found[0].line).toBe(2)
  })

  it('finds a raw control nested in v-if / v-for', () => {
    expect(
      rawControls(sfc('<ul><li v-for="x in y"><input v-if="x" /></li></ul>')),
    ).toHaveLength(1)
  })

  it('accepts the names the host provides', () => {
    expect(
      foreignFrappeUiImports(
        "import { Button, FormControl as Field, toast } from 'frappe-ui'\nimport { ref } from 'vue'",
      ),
    ).toEqual([])
    expect(
      foreignFrappeUiImports(`import {
  Badge,
  Tooltip,
} from 'frappe-ui'`),
    ).toEqual([])
  })

  it('does not read an import placed before the frappe-ui one as part of it', () => {
    expect(
      foreignFrappeUiImports(
        [
          "import { ref, computed } from 'vue'",
          "import { onMounted } from 'vue'; import { Button } from 'frappe-ui'",
          "import Local from './Local.vue'",
          "import 'side-effect.css'",
          "import { Badge } from 'frappe-ui'",
          "import type { Foo } from '@/types'",
        ].join('\n'),
      ),
    ).toEqual([])
    const found = foreignFrappeUiImports(
      [
        "import { ref } from 'vue'",
        "import { Button, Autocomplete } from 'frappe-ui'",
      ].join('\n'),
    )
    expect(found).toEqual([{ line: 2, name: 'Autocomplete' }])
  })

  it('finds names the host does not provide, namespace and subpath imports', () => {
    const found = foreignFrappeUiImports(
      [
        "import { Button, Autocomplete, createResource } from 'frappe-ui'",
        "import * as ui from 'frappe-ui'",
        "import { Editor } from 'frappe-ui/editor'",
      ].join('\n'),
    )
    expect(found.map((f) => f.name)).toEqual([
      'Autocomplete',
      'createResource',
      '* as ui',
      'frappe-ui/editor',
    ])
    expect(found.map((f) => f.line)).toEqual([1, 1, 2, 3])
  })
})
