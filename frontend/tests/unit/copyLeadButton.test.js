import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'

globalThis.__ = (text, replace = []) =>
  String(text).replace(/\{(\d+)\}/g, (_, i) => replace[i] ?? '')

const call = vi.fn()
const toast = { error: vi.fn(), success: vi.fn() }
const push = vi.fn()
const renderFieldLayoutDialog = vi.fn()
const createDialog = vi.fn()

vi.mock('frappe-ui', () => ({
  Button: {
    props: ['icon', 'tooltip', 'loading', 'label'],
    emits: ['click'],
    render() {
      return h('button', {
        'data-icon': this.icon,
        'data-tooltip': this.tooltip,
        onClick: () => this.$emit('click'),
      })
    },
  },
  call: (...args) => call(...args),
  toast,
  createResource: () => ({ reload: vi.fn() }),
}))
vi.mock('vue-router', () => ({ useRouter: () => ({ push }) }))
vi.mock('@/utils/renderFieldLayoutDialog', () => ({
  renderFieldLayoutDialog: (options) => renderFieldLayoutDialog(options),
}))
vi.mock('@/utils/dialogs', () => ({
  createDialog: (options) => createDialog(options),
}))

const { canCopyLead } = await import('@/composables/leadCopy')
const { default: CopyLeadButton } =
  await import('@/components/CopyLeadButton.vue')

let host
let app

function mount() {
  host = document.createElement('div')
  document.body.appendChild(host)
  app = createApp({ render: () => h(CopyLeadButton, { lead: 'LEAD-1' }) })
  app.config.globalProperties.__ = globalThis.__
  app.mount(host)
}

const click = async () => {
  host.querySelector('button').click()
  await new Promise((resolve) => setTimeout(resolve))
}

const OPTIONS = {
  enabled: true,
  skipped: [],
  fields: [{ fieldname: 'no_of_employees', default: '11-50' }],
}

beforeEach(() => {
  for (const mock of [call, push, renderFieldLayoutDialog, createDialog])
    mock.mockReset()
  toast.error.mockReset()
  toast.success.mockReset()
  canCopyLead.value = true
})
afterEach(() => {
  app?.unmount()
  host?.remove()
})

describe('CopyLeadButton', () => {
  it('is an icon button with a tooltip and is not there while copying is off', async () => {
    mount()
    const button = host.querySelector('button')
    expect(button.getAttribute('data-icon')).toBe('lucide-copy')
    expect(button.getAttribute('data-tooltip')).toBe('Copy lead')
    canCopyLead.value = false
    await nextTick()
    expect(host.querySelector('button')).toBeNull()
  })

  it('asks the configured fields with the values of the lead', async () => {
    call.mockResolvedValueOnce(OPTIONS)
    mount()
    await click()
    expect(call).toHaveBeenCalledWith(
      'crm.api.lead_copy.get_lead_copy_options',
      {
        lead: 'LEAD-1',
      },
    )
    const dialog = renderFieldLayoutDialog.mock.calls[0][0]
    expect(dialog.doctype).toBe('CRM Lead')
    expect(dialog.fieldnames).toEqual(['no_of_employees'])
    expect(dialog.defaults).toEqual({ no_of_employees: '11-50' })
    expect(dialog.title).toBe('Copy lead')
    expect(dialog.submitLabel).toBe('Copy')
    expect(dialog.cancelLabel).toBe('Cancel')
  })

  it('copies with the answers and opens the copy', async () => {
    call.mockResolvedValueOnce(OPTIONS)
    mount()
    await click()
    call.mockResolvedValueOnce('LEAD-2')
    await renderFieldLayoutDialog.mock.calls[0][0].onSubmit({
      no_of_employees: '51-200',
      ignored: 'x',
    })
    expect(call).toHaveBeenLastCalledWith('crm.api.lead_copy.copy_lead', {
      lead: 'LEAD-1',
      changes: { no_of_employees: '51-200' },
    })
    expect(push).toHaveBeenCalledWith({
      name: 'Lead',
      params: { leadId: 'LEAD-2' },
    })
    expect(toast.success).toHaveBeenCalledWith('Lead copied')
  })

  it('keeps the dialog open with the reason when the copy fails', async () => {
    call.mockResolvedValueOnce(OPTIONS)
    mount()
    await click()
    call.mockRejectedValueOnce({ messages: ['No permission to create leads'] })
    await expect(
      renderFieldLayoutDialog.mock.calls[0][0].onSubmit({
        no_of_employees: '1-10',
      }),
    ).rejects.toThrow('No permission to create leads')
    expect(push).not.toHaveBeenCalled()
  })

  it('asks for a confirmation when no field is configured', async () => {
    call.mockResolvedValueOnce({ ...OPTIONS, fields: [] })
    mount()
    await click()
    expect(renderFieldLayoutDialog).not.toHaveBeenCalled()
    const dialog = createDialog.mock.calls[0][0]
    expect(dialog.actions[0].iconLeft).toBe('lucide-copy')
    call.mockResolvedValueOnce('LEAD-3')
    const close = vi.fn()
    await dialog.actions[0].onClick({ close })
    expect(call).toHaveBeenLastCalledWith('crm.api.lead_copy.copy_lead', {
      lead: 'LEAD-1',
      changes: {},
    })
    expect(close).toHaveBeenCalled()
    expect(push).toHaveBeenCalledWith({
      name: 'Lead',
      params: { leadId: 'LEAD-3' },
    })
  })

  it('a failed confirmation copy shows the reason and leaves the dialog open', async () => {
    call.mockResolvedValueOnce({ ...OPTIONS, fields: [] })
    mount()
    await click()
    const close = vi.fn()
    call.mockRejectedValueOnce({ messages: ['Boom'] })
    await createDialog.mock.calls[0][0].actions[0].onClick({ close })
    expect(toast.error).toHaveBeenCalledWith('Boom')
    expect(close).not.toHaveBeenCalled()
  })

  it('a field removed from the lead is skipped with a console warning, the copy still works', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    call.mockResolvedValueOnce({ ...OPTIONS, skipped: ['removed_field'] })
    mount()
    await click()
    expect(warn).toHaveBeenCalled()
    expect(renderFieldLayoutDialog).toHaveBeenCalled()
    warn.mockRestore()
  })

  it('says so when copying was switched off meanwhile, and when the server fails', async () => {
    call.mockResolvedValueOnce({ enabled: false, fields: [], skipped: [] })
    mount()
    await click()
    expect(toast.error).toHaveBeenCalledWith(
      'Copying a lead is not switched on',
    )
    call.mockRejectedValueOnce({ messages: ['Server says no'] })
    await click()
    expect(toast.error).toHaveBeenCalledWith('Server says no')
    expect(renderFieldLayoutDialog).not.toHaveBeenCalled()
  })
})
