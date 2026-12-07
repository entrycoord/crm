import { call } from 'frappe-ui'
import { ref } from 'vue'
import { statusesStore } from '@/stores/statuses'
import { serverMessage } from '@/utils/statusSettings'

const API = 'crm.api.status_settings'

// State and server calls of the Statuses settings page for one status doctype
// ("CRM Lead Status" | "CRM Deal Status"). Every change reloads the list from the server (the
// server is the one source of truth) and the shared status store the rest of the CRM reads,
// so dropdowns and boards change without a page reload.
export function useStatusSettings(doctype) {
  const data = ref(null)
  const loading = ref(false)
  const error = ref('')
  const { reloadStatuses } = statusesStore()

  async function load() {
    loading.value = true
    error.value = ''
    try {
      data.value = await call(`${API}.get_statuses`, { doctype })
    } catch (e) {
      // the last good list stays visible; the page shows why it is not fresh
      error.value = serverMessage(e, __('The statuses could not be loaded.'))
    } finally {
      loading.value = false
    }
  }

  // a change: run it, then take the new state whatever the outcome (a failed change is
  // often the page showing a stale list, e.g. a status another manager just deleted)
  async function change(method, args) {
    try {
      return await call(`${API}.${method}`, { doctype, ...args })
    } finally {
      await load()
      reloadStatuses(doctype)
    }
  }

  return {
    data,
    loading,
    error,
    load,
    create: (values) => change('create_status', values),
    update: (name, values) => change('update_status', { name, ...values }),
    reorder: (names) =>
      change('reorder_statuses', { names: JSON.stringify(names) }),
    rename: (name, newName) =>
      change('rename_status', { name, new_name: newName }),
    remove: (name) => change('delete_status', { name }),
    merge: (name, target, expectedCount) =>
      change('merge_status', { name, target, expected_count: expectedCount }),
    reconcile: () => change('reconcile_kanban_views', {}),
    preview: (name, target) =>
      call(`${API}.get_merge_preview`, {
        doctype,
        name,
        target: target || null,
      }),
  }
}
