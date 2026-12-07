import { createApp } from 'vue'
import { disableSettingModalOutsideClick } from '@/composables/settings'
import { EXTENSION_CONTRACT_VERSION } from './hostApi'
import { registerPage } from './registry'

// The host side of the extension contract (see ./README.md): `window.crmExtensionHost`
// is what a bundle's build maps `vue` and `frappe-ui` to, and what it registers with.
// Everything heavy (Vue, frappe-ui names, CRM components, plugin setup) is passed in by
// main.js, so this file stays testable without loading the SPA.

// `ctx` handed to `mount(el, ctx)` of one page. `extras` adds what only that kind of page has:
// a record tab gets `{ kind: 'record-tab', record: { doctype, name } }`, a Settings page
// (the default) has `kind: 'settings'`.
export function createExtensionContext({
  key,
  components,
  setupApp,
  translate,
  call,
  extras = {},
}) {
  let dirty = false
  const kind = extras.kind || 'settings'
  const ctx = {
    version: EXTENSION_CONTRACT_VERSION,
    kind,
    key,
    ...extras,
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
    // Settings page: true while the page holds unsaved edits, the dialog then ignores clicks
    // outside it, so they are not lost by accident. A record tab has no such dialog: there
    // setDirty only records the flag (nothing is blocked).
    setDirty(value) {
      dirty = Boolean(value)
      if (kind === 'settings') disableSettingModalOutsideClick.value = dirty
    },
    // called by the loader when the page goes away
    release() {
      if (dirty && kind === 'settings') {
        disableSettingModalOutsideClick.value = false
      }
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
    context: (key, extras) =>
      createExtensionContext({
        key,
        components,
        setupApp,
        translate,
        call,
        extras,
      }),
  }
}
