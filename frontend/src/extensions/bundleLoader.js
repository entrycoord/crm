import { EXTENSION_CONTRACT_VERSION } from './hostApi'
import { getRegisteredPage } from './registry'

// Loads the script (and optional stylesheet) of an extension bundle, once per URL,
// and returns what the bundle registered. Shared by every kind of extension page.
// A failed load is never cached, so "Try again" can load it again.

// the URL comes from the server boot, but still only plain web or same-site
// links may end up in a <script src> / <link href>
export function normalizeBundleUrl(value) {
  if (typeof value !== 'string') return ''
  const url = value.trim()
  if (/^https?:\/\/\S+$/i.test(url) || /^\/(?!\/)\S*$/.test(url)) return url
  return ''
}

const scripts = new Map()
const stylesheets = new Map()

function loadScript(url) {
  if (scripts.has(url)) return scripts.get(url)
  const promise = new Promise((resolve, reject) => {
    const script = document.createElement('script')
    script.src = url
    script.async = true
    script.dataset.crmExtension = ''
    script.onload = () => resolve()
    script.onerror = () => {
      script.remove()
      reject(new Error(`Could not load ${url}`))
    }
    document.head.appendChild(script)
  })
  scripts.set(url, promise)
  promise.catch(() => scripts.delete(url))
  return promise
}

// a missing stylesheet makes the page ugly, not unusable: never fatal
function loadStylesheet(url) {
  if (!url) return Promise.resolve()
  if (stylesheets.has(url)) return stylesheets.get(url)
  const promise = new Promise((resolve) => {
    const link = document.createElement('link')
    link.rel = 'stylesheet'
    link.href = url
    link.dataset.crmExtension = ''
    link.onload = () => resolve()
    link.onerror = () => {
      link.remove()
      stylesheets.delete(url)
      console.warn(`CRM extension: could not load stylesheet ${url}`)
      resolve()
    }
    document.head.appendChild(link)
  })
  stylesheets.set(url, promise)
  return promise
}

export class ExtensionContractError extends Error {
  constructor(message) {
    super(message)
    this.name = 'ExtensionContractError'
  }
}

// -> the registered { mount, unmount, contract } of `page.key`; throws when the bundle
// cannot be loaded, did not register the key, or needs a newer host contract.
export async function loadExtensionPage(page) {
  await Promise.all([loadScript(page.bundleUrl), loadStylesheet(page.cssUrl)])
  const registered = getRegisteredPage(page.key)
  if (!registered) {
    throw new Error(
      `The bundle ${page.bundleUrl} did not register "${page.key}"`,
    )
  }
  const needed = Math.max(page.contract || 1, registered.contract || 1)
  if (needed > EXTENSION_CONTRACT_VERSION) {
    throw new ExtensionContractError(
      `"${page.key}" needs extension contract ${needed}, this CRM provides ${EXTENSION_CONTRACT_VERSION}`,
    )
  }
  return registered
}

export function resetBundleLoader() {
  scripts.clear()
  stylesheets.clear()
}
