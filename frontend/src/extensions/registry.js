import { EXTENSION_CONTRACT_VERSION } from './hostApi'

// What the loaded bundles registered through `window.crmExtensionHost.register(key, page)`:
//   { mount(el, ctx): void | Promise, unmount(el): void, contract?: number }
const registered = new Map()

// Never throws into the bundle's top-level code: a bad registration is refused with a
// console error, the page then shows its "could not be loaded" card.
export function registerPage(key, page) {
  if (typeof key !== 'string' || !key) {
    console.error('CRM extension: register() needs a page key')
    return false
  }
  if (!page || typeof page.mount !== 'function') {
    console.error(`CRM extension: "${key}" has no mount(el, ctx) function`)
    return false
  }
  const contract = Number.isInteger(page.contract)
    ? page.contract
    : EXTENSION_CONTRACT_VERSION
  registered.set(key, {
    mount: page.mount,
    unmount: typeof page.unmount === 'function' ? page.unmount : () => {},
    contract,
  })
  return true
}

export function getRegisteredPage(key) {
  return registered.get(key) || null
}

export function resetRegistry() {
  registered.clear()
}
