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

import ExtensionSettingsPage from '@/components/Settings/ExtensionSettingsPage.vue'
import { ExtensionContractError } from '@/extensions/bundleLoader'
import { setExtensionHost } from '@/extensions/hostInstance'
import { disableSettingModalOutsideClick } from '@/composables/settings'

const page = {
  key: 'demo',
  label: 'Demo',
  bundleUrl: '/a.js',
  cssUrl: '',
  contract: 1,
}
let roots = []

function mountPage(props = { page }) {
  const root = document.createElement('div')
  document.body.appendChild(root)
  const app = createApp({ render: () => h(ExtensionSettingsPage, props) })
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
  setExtensionHost({ context: (key) => ({ key, release: vi.fn() }) })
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
  disableSettingModalOutsideClick.value = false
  vi.restoreAllMocks()
})

describe('ExtensionSettingsPage', () => {
  it('mounts the bundle into its element and shows it', async () => {
    const mount = vi.fn((el) => {
      el.innerHTML = '<p id="inside">hello</p>'
    })
    loadResult = () => Promise.resolve({ mount, unmount: vi.fn() })
    const { root, state } = mountPage()
    expect(state()).toBe('loading')
    await tick()
    expect(state()).toBe('ready')
    expect(mount).toHaveBeenCalledTimes(1)
    expect(mount.mock.calls[0][1].key).toBe('demo')
    expect(root.querySelector('#inside').textContent).toBe('hello')
  })

  it('waits for an async mount before it reports ready', async () => {
    let finish
    loadResult = () =>
      Promise.resolve({
        mount: () => new Promise((resolve) => (finish = resolve)),
        unmount() {},
      })
    const { state } = mountPage()
    await tick()
    expect(state()).toBe('loading')
    finish()
    await tick()
    expect(state()).toBe('ready')
  })

  it('unmounts the bundle, clears the element and releases the dialog block', async () => {
    const unmount = vi.fn()
    const release = vi.fn()
    setExtensionHost({ context: () => ({ release }) })
    loadResult = () =>
      Promise.resolve({
        mount: (el) => {
          el.innerHTML = '<p>x</p>'
        },
        unmount,
      })
    const { app, root } = mountPage()
    await tick()
    app.unmount()
    expect(unmount).toHaveBeenCalledTimes(1)
    expect(release).toHaveBeenCalledTimes(1)
    expect(root.querySelector('p')).toBeNull()
  })

  it('shows an error card with a retry button when the bundle cannot be loaded', async () => {
    let attempts = 0
    loadResult = () =>
      ++attempts === 1
        ? Promise.reject(new Error('network'))
        : Promise.resolve({ mount() {}, unmount() {} })
    const { root, state } = mountPage()
    await tick()
    expect(state()).toBe('error')
    expect(root.textContent).toContain(
      'This settings page could not be loaded.',
    )
    const retry = root.querySelector('button')
    expect(retry.textContent).toBe('Try again')
    expect(retry.dataset.icon).toBe('lucide-refresh-cw')
    retry.click()
    await tick()
    expect(state()).toBe('ready')
  })

  it('says so when the bundle needs a newer CRM', async () => {
    loadResult = () => Promise.reject(new ExtensionContractError('too new'))
    const { root, state } = mountPage()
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
    const { state } = mountPage()
    await tick()
    expect(state()).toBe('error')
    expect(unmount).toHaveBeenCalled()
  })

  it('a throwing unmount does not break leaving the page', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    loadResult = () =>
      Promise.resolve({
        mount() {},
        unmount: () => {
          throw new Error('boom')
        },
      })
    const { app } = mountPage()
    await tick()
    expect(() => app.unmount()).not.toThrow()
    expect(warn).toHaveBeenCalled()
  })

  it('a missing host is an error card, not a crash', async () => {
    setExtensionHost(null)
    loadResult = () => Promise.resolve({ mount() {}, unmount() {} })
    const { state } = mountPage()
    await tick()
    expect(state()).toBe('error')
  })

  it('leaving the page while it loads never mounts the bundle', async () => {
    let finish
    const mount = vi.fn()
    loadResult = () =>
      new Promise(
        (resolve) => (finish = () => resolve({ mount, unmount() {} })),
      )
    const { app } = mountPage()
    await tick()
    app.unmount()
    finish()
    await tick()
    expect(mount).not.toHaveBeenCalled()
  })
})
