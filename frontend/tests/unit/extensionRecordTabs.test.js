import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'

globalThis.__ = (text) => text

vi.mock('@/components/Icon.vue', () => ({ default: { render: () => h('i') } }))
vi.mock('frappe-ui', () => ({
  Button: {
    props: ['label', 'iconLeft'],
    render() {
      return h('button', { 'data-icon': this.iconLeft }, this.label)
    },
  },
  LoadingIndicator: { render: () => h('span', 'loading') },
}))

let loadResult
vi.mock('@/extensions/bundleLoader', async (importOriginal) => {
  const actual = await importOriginal()
  return { ...actual, loadExtensionPage: vi.fn(() => loadResult()) }
})

import ExtensionRecordTab from '@/components/Activities/ExtensionRecordTab.vue'
import { ExtensionContractError } from '@/extensions/bundleLoader'
import { createExtensionContext } from '@/extensions/host'
import { setExtensionHost } from '@/extensions/hostInstance'
import { disableSettingModalOutsideClick } from '@/composables/settings'
import {
  addRecordTabs,
  normalizeRecordTab,
  readRecordTabs,
} from '@/extensions/recordTabs'

const valid = (overrides = {}) => ({
  key: 'site-media',
  label: 'Site',
  icon: 'lucide-image',
  bundle_url: '/assets/my_app/crm_tabs/site_media.js',
  ...overrides,
})

describe('normalizeRecordTab', () => {
  it('normalises a valid descriptor; both doctypes by default', () => {
    expect(normalizeRecordTab(valid({ css_url: '/assets/x.css' }))).toEqual({
      tab: {
        key: 'site-media',
        label: 'Site',
        icon: 'image',
        doctypes: ['CRM Lead', 'CRM Deal'],
        after: '',
        bundleUrl: '/assets/my_app/crm_tabs/site_media.js',
        cssUrl: '/assets/x.css',
        contract: 1,
      },
    })
  })

  it('takes a tab for the Contact page only when it names it', () => {
    expect(
      normalizeRecordTab(valid({ doctypes: ['Contact'] })).tab.doctypes,
    ).toEqual(['Contact'])
  })

  it('keeps only known doctypes and falls back to the default icon', () => {
    const { tab } = normalizeRecordTab(
      valid({ doctypes: ['CRM Deal', 'User'], icon: 'No Icon!' }),
    )
    expect(tab.doctypes).toEqual(['CRM Deal'])
    expect(tab.icon).toBe('puzzle')
  })

  it.each([
    ['no object', 'x'],
    ['bad key', valid({ key: 'a b' })],
    ['no label', valid({ label: ' ' })],
    ['bad url', valid({ bundle_url: 'javascript:alert(1)' })],
    ['bad contract', valid({ contract: 0 })],
  ])('refuses %s with a reason, without throwing', (_, raw) => {
    expect(normalizeRecordTab(raw).error).toBeTruthy()
  })
})

describe('readRecordTabs', () => {
  it('no registration = no tabs (the stock record pages)', () => {
    expect(readRecordTabs(['activity'], undefined)).toEqual([])
    expect(readRecordTabs(['activity'], 'nope')).toEqual([])
  })

  it('skips bad, duplicate and built-in keys with a warning and keeps the rest', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const tabs = readRecordTabs(
      ['activity', 'emails'],
      [
        valid({ key: 'ok' }),
        valid({ key: 'ok', label: 'again' }),
        valid({ key: 'emails' }),
        { key: 'x' },
        valid({ key: 'second' }),
      ],
    )
    expect(tabs.map((tab) => tab.key)).toEqual(['ok', 'second'])
    expect(warn).toHaveBeenCalledTimes(3)
    warn.mockRestore()
  })
})

describe('addRecordTabs', () => {
  const stock = [
    { name: 'Activity', value: 'activity' },
    { name: 'Data', value: 'data' },
    { name: 'Notes', value: 'notes' },
  ]
  const deps = { label: (text) => `T:${text}`, icon: (name) => `I:${name}` }
  const tabOf = (overrides) => normalizeRecordTab(valid(overrides)).tab

  it('without extension tabs the tabs are the stock ones', () => {
    expect(addRecordTabs(stock, [], 'CRM Lead', deps)).toEqual(stock)
  })

  it('adds the tab of the doctype at the end, translated, with an icon, never taking a built-in name', () => {
    const result = addRecordTabs(
      stock,
      [tabOf({ label: 'Emails' })],
      'CRM Lead',
      deps,
    )
    expect(result.map((tab) => tab.value)).toEqual([
      'activity',
      'data',
      'notes',
      'site-media',
    ])
    expect(result[3]).toMatchObject({
      name: 'extension:site-media',
      label: 'T:Emails',
      iconLeft: 'I:image',
    })
    expect(result[3].extension.key).toBe('site-media')
  })

  it('a tab of another doctype is not added', () => {
    const only = [tabOf({ doctypes: ['CRM Deal'] })]
    expect(addRecordTabs(stock, only, 'CRM Lead', deps)).toEqual(stock)
    expect(addRecordTabs(stock, only, 'CRM Deal', deps)).toHaveLength(4)
  })

  it('`after` puts the tab behind a built-in tab; an unknown `after` means the end', () => {
    const placed = addRecordTabs(
      stock,
      [tabOf({ after: 'data' })],
      'CRM Lead',
      deps,
    )
    expect(placed.map((tab) => tab.value)).toEqual([
      'activity',
      'data',
      'site-media',
      'notes',
    ])
    const unknown = addRecordTabs(
      stock,
      [tabOf({ after: 'gone' })],
      'CRM Lead',
      deps,
    )
    expect(unknown.map((tab) => tab.value).at(-1)).toBe('site-media')
  })

  it('does not change the list it was given', () => {
    const copy = JSON.parse(JSON.stringify(stock))
    addRecordTabs(stock, [tabOf()], 'CRM Lead', deps)
    expect(stock).toEqual(copy)
  })
})

describe('the context of a record tab', () => {
  const make = (extras) =>
    createExtensionContext({
      key: 'site-media',
      components: { Link: {} },
      setupApp: () => {},
      translate: (text) => text,
      call: () => {},
      extras,
    })

  it('carries the record and the same components as a Settings page', () => {
    const ctx = make({
      kind: 'record-tab',
      record: { doctype: 'CRM Lead', name: 'CRM-LEAD-1' },
    })
    expect(ctx.kind).toBe('record-tab')
    expect(ctx.record).toEqual({ doctype: 'CRM Lead', name: 'CRM-LEAD-1' })
    expect(ctx.components).toEqual({ Link: {} })
    expect(make().kind).toBe('settings')
  })

  it('setDirty does not touch the Settings dialog', () => {
    const ctx = make({ kind: 'record-tab' })
    ctx.setDirty(true)
    expect(disableSettingModalOutsideClick.value).toBe(false)
    ctx.release()
    expect(disableSettingModalOutsideClick.value).toBe(false)
  })
})

const tab = {
  key: 'site-media',
  label: 'Site',
  bundleUrl: '/a.js',
  cssUrl: '',
  contract: 1,
}
let roots = []
const contexts = []

function mountTab(props = {}) {
  const root = document.createElement('div')
  document.body.appendChild(root)
  const app = createApp({
    render: () =>
      h(ExtensionRecordTab, {
        tab,
        doctype: 'CRM Lead',
        docname: 'CRM-LEAD-1',
        ...props,
      }),
  })
  app.config.globalProperties.__ = (text) => text
  app.mount(root)
  roots.push({ app, root })
  return {
    app,
    root,
    state: () =>
      root.querySelector('[data-extension-state]').dataset.extensionState,
  }
}
const tick = async () => {
  for (let i = 0; i < 5; i++) await nextTick()
}

beforeEach(() => {
  contexts.length = 0
  setExtensionHost({
    context: (key, extras) => {
      const ctx = { key, ...extras, release: vi.fn() }
      contexts.push(ctx)
      return ctx
    },
  })
  vi.spyOn(console, 'error').mockImplementation(() => {})
})
afterEach(() => {
  roots.forEach(({ app, root }) => {
    try {
      app.unmount()
    } catch {
      // a test may have unmounted it already
    }
    root.remove()
  })
  roots = []
  setExtensionHost(null)
  vi.restoreAllMocks()
})

describe('ExtensionRecordTab', () => {
  it('mounts the bundle with the record in its context', async () => {
    const mount = vi.fn((el) => {
      el.innerHTML = '<p id="inside">hello</p>'
    })
    loadResult = () => Promise.resolve({ mount, unmount: vi.fn() })
    const { root, state } = mountTab()
    expect(state()).toBe('loading')
    await tick()
    expect(state()).toBe('ready')
    expect(contexts[0]).toMatchObject({
      kind: 'record-tab',
      record: { doctype: 'CRM Lead', name: 'CRM-LEAD-1' },
    })
    expect(root.querySelector('#inside').textContent).toBe('hello')
  })

  it('mounts the bundle anew when the page switches to another record', async () => {
    const unmount = vi.fn()
    const mount = vi.fn()
    loadResult = () => Promise.resolve({ mount, unmount })
    const props = { doctype: 'CRM Lead', docname: 'CRM-LEAD-1' }
    const root = document.createElement('div')
    const state = (await import('vue')).reactive({ ...props })
    const app = createApp({
      render: () => h(ExtensionRecordTab, { tab, ...state }),
    })
    app.config.globalProperties.__ = (text) => text
    app.mount(root)
    roots.push({ app, root })
    await tick()
    state.docname = 'CRM-LEAD-2'
    await tick()
    expect(mount).toHaveBeenCalledTimes(2)
    expect(unmount).toHaveBeenCalledTimes(1)
    expect(contexts[1].record.name).toBe('CRM-LEAD-2')
  })

  it('a bundle that cannot be loaded leaves an error card with retry; the page keeps working', async () => {
    let attempts = 0
    loadResult = () =>
      ++attempts === 1
        ? Promise.reject(new Error('network'))
        : Promise.resolve({ mount() {}, unmount() {} })
    const { root, state } = mountTab()
    await tick()
    expect(state()).toBe('error')
    expect(root.textContent).toContain('This tab could not be loaded.')
    const retry = root.querySelector('button')
    expect(retry.dataset.icon).toBe('lucide-refresh-cw')
    retry.click()
    await tick()
    expect(state()).toBe('ready')
  })

  it('says so when the bundle needs a newer CRM', async () => {
    loadResult = () => Promise.reject(new ExtensionContractError('too new'))
    const { root, state } = mountTab()
    await tick()
    expect(state()).toBe('error')
    expect(root.textContent).toContain('newer version of the CRM')
  })

  it('a throwing mount ends in the error card and cleans up', async () => {
    const unmount = vi.fn()
    loadResult = () =>
      Promise.resolve({
        mount: () => {
          throw new Error('boom')
        },
        unmount,
      })
    const { state } = mountTab()
    await tick()
    expect(state()).toBe('error')
    expect(unmount).toHaveBeenCalled()
  })
})
