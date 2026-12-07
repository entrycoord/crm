import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, reactive } from 'vue'

globalThis.__ = (text, replace = []) =>
  String(text).replace(/\{(\d+)\}/g, (_, i) => replace[i] ?? '')

const settings = reactive({
  doc: { enable_lead_copy: 1, lead_copy_fields: [] },
  save: { submit: vi.fn() },
})
const choices = reactive({
  data: [
    { fieldname: 'no_of_employees', label: 'No. of Employees' },
    { fieldname: 'industry', label: 'Industry' },
  ],
})
const reloadCanCopyLead = vi.fn()
const toast = { success: vi.fn(), error: vi.fn() }

vi.mock('frappe-ui', () => ({
  Button: {
    props: ['icon', 'tooltip'],
    emits: ['click'],
    render() {
      return h('button', {
        'data-icon': this.icon,
        'data-tooltip': this.tooltip,
        onClick: () => this.$emit('click'),
      })
    },
  },
  FormControl: {
    props: ['options', 'modelValue', 'type'],
    emits: ['update:modelValue'],
    render() {
      return h(
        'select',
        {
          'data-options': JSON.stringify(this.options),
          onChange: (e) => this.$emit('update:modelValue', e.target.value),
        },
        (this.options || []).map((o) =>
          h('option', { value: o.value }, o.label),
        ),
      )
    },
  },
  Switch: {
    props: ['modelValue'],
    render() {
      return h('i', { 'data-switch': String(this.modelValue) })
    },
  },
  createResource: () => choices,
  toast,
}))
vi.mock('@/stores/settings', () => ({
  getSettings: () => ({ _settings: settings }),
}))
vi.mock('@/composables/leadCopy', () => ({ reloadCanCopyLead }))
vi.mock('~icons/lucide/triangle-alert', () => ({
  default: { render: () => h('i', { 'data-warning': '' }) },
}))

const { default: LeadCopySettings } =
  await import('@/components/Settings/LeadCopySettings.vue')

let host
let app

function mount() {
  host = document.createElement('div')
  document.body.appendChild(host)
  app = createApp({ render: () => h(LeadCopySettings) })
  app.config.globalProperties.__ = globalThis.__
  app.directive('truncate-tip', {})
  app.mount(host)
}

const options = () =>
  JSON.parse(host.querySelector('select').getAttribute('data-options'))

beforeEach(() => {
  settings.doc = { enable_lead_copy: 1, lead_copy_fields: [] }
  settings.save.submit.mockReset()
  settings.save.submit.mockImplementation((_, { onSuccess }) => onSuccess?.())
  reloadCanCopyLead.mockReset()
  toast.success.mockReset()
  toast.error.mockReset()
})
afterEach(() => {
  app?.unmount()
  host?.remove()
})

describe('LeadCopySettings', () => {
  it('lists the configured fields by their label and offers only the others', async () => {
    settings.doc.lead_copy_fields = [{ field_name: 'industry' }]
    mount()
    expect(host.textContent).toContain('Industry')
    expect(options().map((o) => o.value)).toEqual(['', 'no_of_employees'])
  })

  it('shows a field the lead no longer has marked, so it can be removed', async () => {
    settings.doc.lead_copy_fields = [{ field_name: 'removed_field' }]
    mount()
    expect(host.textContent).toContain('removed_field (no longer available)')
    expect(host.querySelector('[data-warning]')).not.toBeNull()
    host.querySelector('button[data-icon="lucide-x"]').click()
    expect(settings.doc.lead_copy_fields).toEqual([])
    expect(settings.save.submit).toHaveBeenCalled()
  })

  it('adds a chosen field and saves, then asks again whether copying is on', async () => {
    mount()
    const select = host.querySelector('select')
    select.value = 'no_of_employees'
    select.dispatchEvent(new Event('change'))
    await nextTick()
    expect(settings.doc.lead_copy_fields).toEqual([
      { field_name: 'no_of_employees' },
    ])
    expect(settings.save.submit).toHaveBeenCalledTimes(1)
    expect(reloadCanCopyLead).toHaveBeenCalled()
    expect(toast.success).toHaveBeenCalled()
  })

  it('ignores the empty choice', () => {
    mount()
    const select = host.querySelector('select')
    select.value = ''
    select.dispatchEvent(new Event('change'))
    expect(settings.save.submit).not.toHaveBeenCalled()
  })

  it('every remove button has an icon and a tooltip', () => {
    settings.doc.lead_copy_fields = [{ field_name: 'industry' }]
    mount()
    const button = host.querySelector('button')
    expect(button.getAttribute('data-icon')).toBe('lucide-x')
    expect(button.getAttribute('data-tooltip')).toBe('Remove')
  })

  it('hides the field list while copying is off', () => {
    settings.doc.enable_lead_copy = 0
    mount()
    expect(host.querySelector('select')).toBeNull()
    expect(host.querySelector('ul')).toBeNull()
  })

  it('shows the reason when saving fails', () => {
    settings.save.submit.mockImplementation((_, { onError }) =>
      onError({ messages: ['Row 1: nonsense is not a field'] }),
    )
    mount()
    const select = host.querySelector('select')
    select.value = 'industry'
    select.dispatchEvent(new Event('change'))
    expect(toast.error).toHaveBeenCalledWith('Row 1: nonsense is not a field')
  })
})
