import './index.css'

import * as Vue from 'vue'
import { createApp } from 'vue'
import { createPinia } from 'pinia'
import { createDialog } from './utils/dialogs'
import { initSocket } from './socket'
import router from './router'
import translationPlugin from './translation'
import { loadDayjsLocale } from './dayjsLocale'
import * as frappeUiEditor from 'frappe-ui/editor'
import { installFrappeUiI18n } from './utils/frappeUiI18n'
import { installFrameworkFiltersI18n } from './utils/frameworkFiltersI18n'
import { getOperators } from '@framework/ui/components/Filter/operators'
import { valueControl } from '@framework/ui/components/Filter/valueControl'
import { conditionOperators } from '@framework/ui/components/ConditionBuilder/internal/operators'
import App from './App.vue'
import vTruncateTip from './directives/truncateTip'
import { installExtensionHost } from './extensions/host'
import { setExtensionHost } from './extensions/hostInstance'
import { hostComponents } from './extensions/hostComponents'
import { hostFrappeUi } from './extensions/hostFrappeUi'

import {
  FrappeUI,
  Button,
  TextInput,
  FormControl,
  ErrorMessage,
  Dialog,
  Alert,
  Badge,
  setConfig,
  frappeRequest,
  dayjs,
  call,
} from 'frappe-ui'

// injects the lucide SVG sprite into the DOM so the IconPicker and lucide Icons
// (used for view icons) can render from it
import { spritePlugin } from 'frappe-ui/experimental'

let globalComponents = {
  Button,
  TextInput,
  FormControl,
  ErrorMessage,
  Dialog,
  Alert,
  Badge,
}

// create a pinia instance
let pinia = createPinia()

let app = createApp(App)

setConfig('resourceFetcher', frappeRequest)

// Plugins, directives and global components every Vue app of the CRM needs. The pages
// that other apps load into the Settings dialog get their own Vue app through
// `ctx.createApp` (extensions/host.js), set up by this same function so the two cannot drift.
function installAppPlugins(target) {
  target.use(FrappeUI)
  target.use(pinia)
  target.use(translationPlugin)
  target.directive('truncate-tip', vTruncateTip)
  for (let key in globalComponents) {
    target.component(key, globalComponents[key])
  }
  target.config.globalProperties.$dialog = createDialog
  target.config.globalProperties.$socket = socket
}

let socket
installAppPlugins(app)
app.use(spritePlugin)
// frappe-ui's editor toolbar presets carry English labels; translate them via __()
installFrappeUiI18n(frappeUiEditor)
// the framework's condition builder and filter carry English operator and Set/Not Set labels
installFrameworkFiltersI18n({ getOperators, conditionOperators, valueControl })
setExtensionHost(
  installExtensionHost({
    vue: Vue,
    frappeUi: hostFrappeUi,
    components: hostComponents,
    // an extension page mounts after the boot, so its app gets the router at once
    setupApp: (target) => {
      installAppPlugins(target)
      target.use(router)
    },
    translate: (...args) => window.__(...args),
    call,
  }),
)
// Product telemetry is not installed in this build: `useTelemetry().capture`
// stays a no-op and no usage-data client is ever loaded.

function mountApp() {
  socket = initSocket()
  app.config.globalProperties.$socket = socket
  // after the boot, so the first navigation sees it
  app.use(router)
  loadDayjsLocale(window.lang, dayjs).finally(() => app.mount('#app'))
}

if (import.meta.env.DEV) {
  frappeRequest({ url: '/api/method/crm.www.crm.get_context_for_dev' }).then(
    (values) => {
      for (let key in values) {
        window[key] = values[key]
      }
      mountApp()
    },
  )
} else {
  mountApp()
}

if (import.meta.env.DEV) {
  window.$dialog = createDialog
}
