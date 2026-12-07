import { afterEach, describe, expect, it, vi } from 'vitest'
import { h } from 'vue'
import { disableSettingModalOutsideClick } from '@/composables/settings'
import { createExtensionContext, installExtensionHost } from '@/extensions/host'
import {
  getRegisteredPage,
  registerPage,
  resetRegistry,
} from '@/extensions/registry'
import {
  EXTENSION_CONTRACT_VERSION,
  HOST_COMPONENT_NAMES,
  HOST_FRAPPE_UI_NAMES,
} from '@/extensions/hostApi'

afterEach(() => {
  resetRegistry()
  disableSettingModalOutsideClick.value = false
  delete window.crmExtensionHost
  vi.restoreAllMocks()
})

describe('registerPage', () => {
  it('stores a valid page and defaults contract and unmount', () => {
    expect(registerPage('a', { mount() {} })).toBe(true)
    const page = getRegisteredPage('a')
    expect(page.contract).toBe(EXTENSION_CONTRACT_VERSION)
    expect(() => page.unmount()).not.toThrow()
  })

  it('refuses without throwing when the page has no mount()', () => {
    const error = vi.spyOn(console, 'error').mockImplementation(() => {})
    expect(registerPage('a', {})).toBe(false)
    expect(registerPage('', { mount() {} })).toBe(false)
    expect(registerPage('a', null)).toBe(false)
    expect(getRegisteredPage('a')).toBeNull()
    expect(error).toHaveBeenCalledTimes(3)
  })
})

describe('extension context', () => {
  const base = () => ({
    key: 'demo',
    components: { Link: {} },
    setupApp: vi.fn(),
    translate: (text) => `T:${text}`,
    call: vi.fn(),
  })

  it('hands over the host pieces', () => {
    const deps = base()
    const ctx = createExtensionContext(deps)
    expect(ctx.version).toBe(EXTENSION_CONTRACT_VERSION)
    expect(ctx.components).toBe(deps.components)
    expect(ctx.call).toBe(deps.call)
    expect(ctx.__('x')).toBe('T:x')
  })

  it('theme follows the document', () => {
    const ctx = createExtensionContext(base())
    document.documentElement.setAttribute('data-theme', 'dark')
    expect(ctx.theme).toBe('dark')
    document.documentElement.removeAttribute('data-theme')
    expect(ctx.theme).toBe('light')
  })

  it('createApp applies the CRM plugin setup', () => {
    const deps = base()
    const app = createExtensionContext(deps).createApp(
      { render: () => h('div') },
      { a: 1 },
    )
    expect(deps.setupApp).toHaveBeenCalledWith(app)
  })

  it('setDirty blocks outside clicks, release lets go again', () => {
    const ctx = createExtensionContext(base())
    ctx.setDirty(true)
    expect(disableSettingModalOutsideClick.value).toBe(true)
    ctx.setDirty(false)
    expect(disableSettingModalOutsideClick.value).toBe(false)
    ctx.setDirty(true)
    ctx.release()
    expect(disableSettingModalOutsideClick.value).toBe(false)
  })

  it('release never clears a block set by someone else', () => {
    disableSettingModalOutsideClick.value = true
    createExtensionContext(base()).release()
    expect(disableSettingModalOutsideClick.value).toBe(true)
  })
})

describe('installExtensionHost', () => {
  it('exposes a frozen host with vue, frappe-ui and register', () => {
    const vue = { ref: 1 }
    const frappeUi = { Button: 1 }
    const { host, context } = installExtensionHost({
      vue,
      frappeUi,
      components: {},
      setupApp() {},
      translate: (x) => x,
      call() {},
    })
    expect(window.crmExtensionHost).toBe(host)
    expect(Object.isFrozen(host)).toBe(true)
    expect(host).toMatchObject({
      contract: EXTENSION_CONTRACT_VERSION,
      vue,
      frappeUi,
    })
    expect(host.register).toBe(registerPage)
    expect(context('k').key).toBe('k')
  })
})

describe('the declared names match the real host', () => {
  it('HOST_FRAPPE_UI_NAMES are exactly what hostFrappeUi exports', async () => {
    const { hostFrappeUi } = await import('@/extensions/hostFrappeUi')
    expect(Object.keys(hostFrappeUi).sort()).toEqual(
      [...HOST_FRAPPE_UI_NAMES].sort(),
    )
    for (const name of HOST_FRAPPE_UI_NAMES)
      expect(hostFrappeUi[name]).toBeTruthy()
  }, 60000)

  it('HOST_COMPONENT_NAMES are exactly what hostComponents exports', async () => {
    const { hostComponents } = await import('@/extensions/hostComponents')
    expect(Object.keys(hostComponents).sort()).toEqual(
      [...HOST_COMPONENT_NAMES].sort(),
    )
    for (const name of HOST_COMPONENT_NAMES)
      expect(hostComponents[name]).toBeTruthy()
  }, 60000)
})
