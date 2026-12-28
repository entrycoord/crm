import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, reactive } from 'vue'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

globalThis.__ = (text) => text

const settings = reactive({
  doc: { converted_leads_in_list: 'Hide' },
  save: { submit: vi.fn() },
})
const toast = { success: vi.fn(), error: vi.fn() }

vi.mock('frappe-ui', () => ({
  FormControl: {
    props: ['options', 'modelValue', 'type'],
    emits: ['update:modelValue'],
    render() {
      return h(
        'select',
        {
          value: this.modelValue,
          'data-options': JSON.stringify(this.options),
          onChange: (e) => this.$emit('update:modelValue', e.target.value),
        },
        (this.options || []).map((o) =>
          h('option', { value: o.value }, o.label),
        ),
      )
    },
  },
  toast,
}))
vi.mock('@/stores/settings', () => ({
  getSettings: () => ({ _settings: settings }),
}))

const {
  defaultLeadListFilters,
  leadListFilters,
  setConvertedLeadsInList,
  showConvertedLeads,
} = await import('@/composables/useConvertedLeads')
const { default: ConvertedLeadsSetting } =
  await import('@/components/Settings/ConvertedLeadsSetting.vue')

describe('lead list filters', () => {
  it('Hide keeps converted leads out; Show applies no filter', () => {
    expect(leadListFilters(false)).toEqual({ converted: 0 })
    expect(leadListFilters(true)).toEqual({})
  })

  it('follows the setting: only "Show" shows, anything else hides', () => {
    setConvertedLeadsInList('Show')
    expect(showConvertedLeads.value).toBe(true)
    expect(defaultLeadListFilters.value).toEqual({})
    setConvertedLeadsInList('Hide')
    expect(defaultLeadListFilters.value).toEqual({ converted: 0 })
    setConvertedLeadsInList('')
    expect(showConvertedLeads.value).toBe(false)
    setConvertedLeadsInList(undefined)
    expect(defaultLeadListFilters.value).toEqual({ converted: 0 })
  })

  it('starts from the boot value of the page', async () => {
    vi.resetModules()
    window.converted_leads_in_list = 'Show'
    const shown = await import('@/composables/useConvertedLeads')
    expect(shown.showConvertedLeads.value).toBe(true)
    window.converted_leads_in_list = undefined
    vi.resetModules()
    const hidden = await import('@/composables/useConvertedLeads')
    expect(hidden.showConvertedLeads.value).toBe(false)
  })

  it('the lead list page takes its filter from the setting, not a hard-coded one', () => {
    const page = readFileSync(
      join(import.meta.dirname, '../../src/pages/Leads.vue'),
      'utf8',
    )
    expect(page).toContain(':filters="listFilters"')
    expect(page).toContain('...defaultLeadListFilters.value')
    expect(page).not.toMatch(/converted:\s*0/)
  })
})

describe('ConvertedLeadsSetting', () => {
  let host
  let app

  function mount() {
    host = document.createElement('div')
    document.body.appendChild(host)
    app = createApp({ render: () => h(ConvertedLeadsSetting) })
    app.config.globalProperties.__ = globalThis.__
    app.directive('truncate-tip', {})
    app.mount(host)
  }

  beforeEach(() => {
    setConvertedLeadsInList('Hide')
    settings.doc = { converted_leads_in_list: 'Hide' }
    settings.save.submit.mockReset()
    settings.save.submit.mockImplementation((_, { onSuccess }) => onSuccess?.())
    toast.success.mockReset()
    toast.error.mockReset()
  })
  afterEach(() => {
    app?.unmount()
    host?.remove()
  })

  it('offers Hide and Show, Hide for an unset value', () => {
    settings.doc = {}
    mount()
    const select = host.querySelector('select')
    expect(JSON.parse(select.getAttribute('data-options'))).toEqual([
      { label: 'Hide', value: 'Hide' },
      { label: 'Show', value: 'Show' },
    ])
    expect(select.value).toBe('Hide')
  })

  it('saves the choice and switches the lead list at once', async () => {
    mount()
    const select = host.querySelector('select')
    select.value = 'Show'
    select.dispatchEvent(new Event('change'))
    await nextTick()
    expect(settings.doc.converted_leads_in_list).toBe('Show')
    expect(settings.save.submit).toHaveBeenCalledTimes(1)
    expect(showConvertedLeads.value).toBe(true)
    expect(toast.success).toHaveBeenCalled()
  })

  it('a failed save leaves the list as it was and shows the reason', async () => {
    settings.save.submit.mockImplementation((_, { onError }) =>
      onError?.({ messages: ['No permission'] }),
    )
    mount()
    const select = host.querySelector('select')
    select.value = 'Show'
    select.dispatchEvent(new Event('change'))
    await nextTick()
    expect(showConvertedLeads.value).toBe(false)
    expect(toast.error).toHaveBeenCalledWith('No permission')
  })
})
