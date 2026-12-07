import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  ExtensionContractError,
  loadExtensionPage,
  normalizeBundleUrl,
  resetBundleLoader,
} from '@/extensions/bundleLoader'
import { registerPage, resetRegistry } from '@/extensions/registry'
import { EXTENSION_CONTRACT_VERSION } from '@/extensions/hostApi'

const page = (overrides = {}) => ({
  key: 'demo',
  bundleUrl: '/assets/demo/bundle.js',
  cssUrl: '/assets/demo/bundle.css',
  contract: 1,
  ...overrides,
})

// happy-dom does not fetch scripts: the elements are recorded and answered by hand
let behaviour
let created
function answerElements() {
  vi.spyOn(document.head, 'appendChild').mockImplementation((el) => {
    created.push(el)
    const url = el.src || el.href
    const outcome = behaviour(url, el.tagName)
    queueMicrotask(() => (outcome === 'error' ? el.onerror?.() : el.onload?.()))
    return el
  })
}
const count = (tag) => created.filter((el) => el.tagName === tag).length

beforeEach(() => {
  resetBundleLoader()
  resetRegistry()
  created = []
  behaviour = (url, tag) => {
    if (tag === 'SCRIPT') registerPage('demo', { mount() {}, unmount() {} })
    return 'ok'
  }
  answerElements()
})
afterEach(() => vi.restoreAllMocks())

describe('normalizeBundleUrl', () => {
  it.each([
    ['/assets/a.js', '/assets/a.js'],
    ['https://cdn.example/a.js', 'https://cdn.example/a.js'],
    ['  /assets/a.js ', '/assets/a.js'],
    ['//evil.example/a.js', ''],
    ['javascript:alert(1)', ''],
    ['/a b.js', ''],
    [5, ''],
    [undefined, ''],
  ])('%s -> %s', (input, expected) => {
    expect(normalizeBundleUrl(input)).toBe(expected)
  })
})

describe('loadExtensionPage', () => {
  it('loads script and stylesheet and returns the registered page', async () => {
    const registered = await loadExtensionPage(page())
    expect(typeof registered.mount).toBe('function')
    expect(count('SCRIPT')).toBe(1)
    expect(count('LINK')).toBe(1)
  })

  it('loads each URL once', async () => {
    await loadExtensionPage(page())
    await loadExtensionPage(page())
    expect(count('SCRIPT')).toBe(1)
    expect(count('LINK')).toBe(1)
  })

  it('does not cache a failed load: "try again" loads it again', async () => {
    let fail = true
    behaviour = (url, tag) => {
      if (fail) return 'error'
      if (tag === 'SCRIPT') registerPage('demo', { mount() {} })
      return 'ok'
    }
    await expect(loadExtensionPage(page({ cssUrl: '' }))).rejects.toThrow(
      'Could not load',
    )
    fail = false
    await expect(loadExtensionPage(page({ cssUrl: '' }))).resolves.toBeTruthy()
  })

  it('a missing stylesheet is not fatal', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    behaviour = (url, tag) => {
      if (tag === 'LINK') return 'error'
      registerPage('demo', { mount() {} })
      return 'ok'
    }
    await expect(loadExtensionPage(page())).resolves.toBeTruthy()
    expect(warn).toHaveBeenCalled()
  })

  it('fails when the bundle did not register the key', async () => {
    behaviour = () => 'ok'
    await expect(loadExtensionPage(page())).rejects.toThrow('did not register')
  })

  it('refuses a bundle built for a newer contract', async () => {
    behaviour = (url, tag) => {
      if (tag === 'SCRIPT') {
        registerPage('demo', {
          mount() {},
          contract: EXTENSION_CONTRACT_VERSION + 1,
        })
      }
      return 'ok'
    }
    await expect(loadExtensionPage(page())).rejects.toBeInstanceOf(
      ExtensionContractError,
    )
  })

  it('refuses a descriptor that asks for a newer contract', async () => {
    await expect(
      loadExtensionPage(page({ contract: EXTENSION_CONTRACT_VERSION + 1 })),
    ).rejects.toBeInstanceOf(ExtensionContractError)
  })
})
