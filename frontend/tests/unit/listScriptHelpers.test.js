import { describe, expect, it, vi, beforeEach } from 'vitest'
import { createApp, h, nextTick, ref } from 'vue'

const formDialog = vi.hoisted(() => vi.fn())
vi.mock('@/utils/renderFieldLayoutDialog', () => ({
  renderFieldLayoutDialog: formDialog,
}))
vi.mock('frappe-ui', () => ({
  call: vi.fn(),
  toast: { success: vi.fn(), error: vi.fn() },
}))
vi.mock('@/utils/scriptToast', () => ({
  createToast: vi.fn(),
  scriptToast: Object.assign(vi.fn(), { success: vi.fn() }),
}))
vi.mock('@/stores/global', () => ({
  globalStore: () => ({ $dialog: vi.fn(), $socket: {} }),
}))
vi.mock('@framework/ui/telemetry', () => ({
  useTelemetry: () => ({ capture: vi.fn() }),
}))
vi.mock('vue-router', () => ({ useRouter: () => ({}) }))
vi.mock('@/utils', () => ({
  // the real one: runs the script text the way the CRM does (utils/index.js)
  setupListCustomizations: async (data, obj) => {
    const fn = new Function(data.list_script + '\nreturn setupList')()
    const result = (await fn(obj)) || {}
    data.bulkActions = result.bulk_actions || []
    data.listActions = result.actions || []
    return { actions: data.listActions, bulkActions: data.bulkActions }
  },
}))
vi.mock('@/components/Modals/EditValueModal.vue', () => ({ default: {} }))
vi.mock('@/components/Modals/AssignmentModal.vue', () => ({ default: {} }))

import ListBulkActions from '@/components/ListBulkActions.vue'
import { listScriptHelpers } from '@/utils/listScriptHelpers'

const SCRIPT = `
function setupList(context) {
  window.__setupContext = context
  return {
    bulk_actions: [
      { label: 'Settle', onClick: (c) => { window.__clickContext = c } },
    ],
  }
}`

async function mountWithScript(script) {
  const list = ref({ data: { list_script: script }, reload: vi.fn() })
  const holder = {}
  const app = createApp({
    render: () =>
      h(ListBulkActions, {
        ref: (r) => (holder.bulk = r),
        modelValue: list.value,
        doctype: 'CRM Lead',
        options: { hideEdit: true, hideDelete: true, hideAssign: true },
      }),
  })
  // registered globally by the CRM (main.js)
  app.component('DeleteLinkedDocModal', { render: () => null })
  app.component('BulkDeleteLinkedDocModal', { render: () => null })
  app.mount(document.createElement('div'))
  await new Promise((resolve) => setTimeout(resolve, 0))
  await nextTick()
  return holder.bulk
}

beforeEach(() => {
  delete window.__setupContext
  delete window.__clickContext
})

describe('list script helpers', () => {
  it('are toast, createToast and formDialog', () => {
    const helpers = listScriptHelpers()
    expect(Object.keys(helpers).sort()).toEqual([
      'createToast',
      'formDialog',
      'toast',
    ])
    expect(helpers.formDialog).toBe(formDialog)
  })

  it('reach setupList(context) of a list script', async () => {
    await mountWithScript(SCRIPT)
    expect(window.__setupContext.formDialog).toBe(formDialog)
    expect(typeof window.__setupContext.toast).toBe('function')
    expect(typeof window.__setupContext.createToast).toBe('function')
  })

  it('reach the onClick context of a bulk action', async () => {
    const bulk = await mountWithScript(SCRIPT)
    const actions = bulk.bulkActions(['LEAD-1'], vi.fn())
    expect(actions.map((a) => a.label)).toContain('Settle')
    actions.find((a) => a.label === 'Settle').onClick()
    expect(window.__clickContext.formDialog).toBe(formDialog)
    expect(typeof window.__clickContext.toast).toBe('function')
    expect(window.__clickContext.selections).toEqual(['LEAD-1'])
  })
})
