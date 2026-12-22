import { beforeEach, describe, expect, it, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

globalThis.__ = (text) => text

// the real helper pulls in the icon set; the tests only need a stand-in
vi.mock('@/utils/spriteIcon', () => ({ spriteIcon: (name) => name }))

const PAGES = {
  'Lead.vue': 'CRM Lead',
  'MobileLead.vue': 'CRM Lead',
  'Deal.vue': 'CRM Deal',
  'MobileDeal.vue': 'CRM Deal',
}

const tab = (extra = {}) => ({
  key: 'site-media',
  label: 'Site',
  icon: 'lucide-image',
  bundle_url: '/assets/my_app/crm_tabs/site_media.js',
  ...extra,
})

describe('every record page loads the extension tabs', () => {
  it.each(Object.entries(PAGES))(
    '%s passes its tabs through withExtensionTabs for %s',
    (file, doctype) => {
      const source = readFileSync(
        join(import.meta.dirname, '../../src/pages', file),
        'utf8',
      )
      expect(source).toContain(
        "import { withExtensionTabs } from '@/composables/useRecordTabs'",
      )
      expect(source).toMatch(
        new RegExp(
          `return withExtensionTabs\\(\\s*tabOptions\\.filter\\([^]*?,\\s*'${doctype}',\\s*\\)`,
        ),
      )
    },
  )
})

describe('the contact pages load the extension tabs', () => {
  it.each(['Contact.vue', 'MobileContact.vue'])(
    '%s passes its tabs through withExtensionTabs and renders them',
    (file) => {
      const source = readFileSync(
        join(import.meta.dirname, '../../src/pages', file),
        'utf8',
      )
      expect(source).toMatch(
        /const tabs = withExtensionTabs\([^]*?'Contact',\s*\)/,
      )
      expect(source).toMatch(/<ExtensionRecordTab[^>]*?doctype="Contact"/)
    },
  )
})

describe('withExtensionTabs on the tabs of a phone page', () => {
  beforeEach(() => {
    vi.resetModules()
    window.extensions = {
      record_tabs: [tab(), tab({ key: 'deal-only', doctypes: ['CRM Deal'] })],
    }
  })

  // the tab list of MobileLead/MobileDeal: a Details tab first, then the activity tabs
  const mobileTabs = [
    { name: 'Details', value: 'details', label: 'Details' },
    { name: 'Activity', value: 'activity', label: 'Activity' },
    { name: 'Quotations', value: 'quotations', label: 'Quotations' },
  ]

  it('adds the tab of the doctype; Activities opens it by `value`, the Details panel is untouched', async () => {
    const { withExtensionTabs } = await import('@/composables/useRecordTabs')
    const lead = withExtensionTabs(mobileTabs, 'CRM Lead')
    expect(lead.map((t) => t.value)).toEqual([
      'details',
      'activity',
      'quotations',
      'site-media',
    ])
    const extension = lead.at(-1)
    expect(extension.name).toBe('extension:site-media')
    expect(extension.extension.bundleUrl).toBe(
      '/assets/my_app/crm_tabs/site_media.js',
    )
    // a Details-panel check on `name` never mistakes it for the details tab
    expect(lead.filter((t) => t.name === 'Details')).toHaveLength(1)

    const deal = withExtensionTabs(mobileTabs, 'CRM Deal')
    expect(deal.map((t) => t.value)).toContain('deal-only')
  })

  it('without registrations the tabs stay as they are', async () => {
    window.extensions = undefined
    const { withExtensionTabs } = await import('@/composables/useRecordTabs')
    expect(withExtensionTabs(mobileTabs, 'CRM Lead')).toEqual(mobileTabs)
  })
})
