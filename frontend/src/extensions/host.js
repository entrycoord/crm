import { createApp } from 'vue'
import { disableSettingModalOutsideClick } from '@/composables/settings'
import { EXTENSION_CONTRACT_VERSION } from './hostApi'
import { registerPage } from './registry'

// The host side of the extension contract (see ./README.md): `window.crmExtensionHost`
// is what a bundle's build maps `vue` and `frappe-ui` to, and what it registers with.
// Everything heavy (Vue, frappe-ui names, CRM components, plugin setup) is passed in by
// main.js, so this file stays testable without loading the SPA.

// `ctx` handed to `mount(el, ctx)` of one page
export function createExtensionContext({
  key,
  components,
  setupApp,
  translate,
  call,
}) {
  let dirty = false
  const ctx = {
    version: EXTENSION_CONTRACT_VERSION,
    key,
    // the CRM's own, fixed controls: use them instead of <input>/<select>
    components,
    call,
    __: translate,
    get theme() {
      return document.documentElement.getAttribute('data-theme') || 'light'
    },
    // A Vue app that already has the CRM plugins (frappe-ui, pinia, router, translations,
    // global components): `const app = ctx.createApp(Root, props); app.mount(el)`.
    createApp(root, props) {
      const app = createApp(root, props)
      setupApp(app)
      return app
    },
    // true while the page holds unsaved edits: the Settings dialog then ignores
    // clicks outside it, so they are not lost by accident
    setDirty(value) {
      dirty = Boolean(value)
      disableSettingModalOutsideClick.value = dirty
    },
    // called by the loader when the page goes away
    release() {
      if (dirty) disableSettingModalOutsideClick.value = false
      dirty = false
    },
  }
  return ctx
}

export function installExtensionHost({
  vue,
  frappeUi,
  components,
  setupApp,
  translate,
  call,
}) {
  const host = Object.freeze({
    contract: EXTENSION_CONTRACT_VERSION,
    vue,
    frappeUi,
    register: registerPage,
  })
  window.crmExtensionHost = host
  return {
    host,
    context: (key) =>
      createExtensionContext({ key, components, setupApp, translate, call }),
  }
}
