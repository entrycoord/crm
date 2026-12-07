import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, reactive } from 'vue'

globalThis.__ = (text, replace = []) =>
  String(text).replace(/\{(\d+)\}/g, (_, i) => replace[i] ?? '')

const resources = []
const socket = { on: vi.fn(), off: vi.fn() }

vi.mock('frappe-ui', () => ({
  Badge: {
    props: ['label', 'theme'],
    render() {
      return h('span', { 'data-badge': this.label, 'data-theme': this.theme }, [
        this.$slots.prefix?.(),
        this.label,
      ])
    },
  },
  Tooltip: {
    props: ['text'],
    render() {
      return h('span', { 'data-tooltip': this.text }, this.$slots.default?.())
    },
  },
  createResource: (options) => {
    const resource = reactive({
      ...options,
      data: null,
      loading: false,
      fetched: true,
      reload: vi.fn(),
    })
    resources.push(resource)
    return resource
  },
}))
vi.mock('@/stores/global', () => ({ globalStore: () => ({ $socket: socket }) }))
vi.mock('@/utils', () => ({ formatDate: (value) => String(value) }))
vi.mock('@/utils/numberFormat.js', () => ({
  formatCurrency: (value, format, currency) => `${currency} ${value}`,
}))
vi.mock('@/components/ListViews/EmptyState.vue', () => ({
  default: {
    props: ['title', 'description'],
    render() {
      return h('div', { 'data-empty': this.description }, this.title)
    },
  },
}))
vi.mock('~icons/lucide/badge-check', () => ({
  default: { render: () => h('i') },
}))
vi.mock('~icons/lucide/tag', () => ({ default: { render: () => h('i') } }))
vi.mock('~icons/lucide/triangle-alert', () => ({
  default: { render: () => h('i') },
}))
vi.mock('@/components/Icons/ArrowUpRightIcon.vue', () => ({
  default: { render: () => h('i') },
}))
vi.mock('@/components/Icons/LoadingIndicator.vue', () => ({
  default: { render: () => h('i', 'loading') },
}))

const { quotationGates } = await import('@/composables/erpnext')
const { default: QuotationsList } =
  await import('@/components/Activities/QuotationsList.vue')

const ROW = {
  name: 'SAL-QTN-1',
  status: 'Open',
  grand_total: 100,
  currency: 'USD',
  transaction_date: '2026-12-01',
  valid_till: null,
  docstatus: 1,
  url: 'http://x/app/quotation/SAL-QTN-1',
  accepted: false,
  from_lead: false,
}

let host
let app

function mount(props) {
  host = document.createElement('div')
  document.body.appendChild(host)
  app = createApp({ render: () => h(QuotationsList, props) })
  app.config.globalProperties.__ = globalThis.__
  app.directive('truncate-tip', {})
  app.mount(host)
  return resources.at(-1)
}

beforeEach(() => {
  resources.length = 0
  socket.on.mockClear()
  socket.off.mockClear()
  quotationGates.value = {}
})
afterEach(() => {
  app?.unmount()
  host?.remove()
})

describe('QuotationsList', () => {
  it('asks for the quotations of the record it is on', () => {
    const resource = mount({ doctype: 'CRM Lead', docname: 'LEAD-1' })
    expect(resource.url).toMatch(/erpnext_crm_settings\.get_record_quotations$/)
    expect(resource.params).toEqual({ doctype: 'CRM Lead', name: 'LEAD-1' })
    expect(mountDeal().params).toEqual({ doctype: 'CRM Deal', name: 'DEAL-1' })
  })

  it('shows variant, accepted mark and the revision of each quotation', async () => {
    const resource = mount({ doctype: 'CRM Lead', docname: 'LEAD-1' })
    resource.data = [
      { ...ROW, crm_variant: 'Premium', accepted: true },
      { ...ROW, name: 'SAL-QTN-2', amended_from: 'SAL-QTN-0' },
    ]
    await nextTick()
    const html = host.innerHTML
    expect(html).toContain('SAL-QTN-1')
    expect(html).toContain('data-badge="Premium"')
    expect(html).toContain('data-badge="Accepted"')
    expect(html).toContain('Revision of SAL-QTN-0')
    expect(host.querySelectorAll('[data-badge="Accepted"]')).toHaveLength(1)
  })

  it('marks a quotation the deal only knows through its lead', async () => {
    const resource = mountDeal()
    resource.data = [{ ...ROW, from_lead: true }]
    await nextTick()
    expect(host.innerHTML).toContain('data-badge="From the lead"')
  })

  it('says out loud that the lead side is half set up instead of staying empty', async () => {
    quotationGates.value = {
      'CRM Lead': { view: true, problem: 'no_lead_field' },
    }
    const resource = mount({ doctype: 'CRM Lead', docname: 'LEAD-1' })
    resource.data = []
    await nextTick()
    expect(host.querySelector('[role="alert"]').textContent).toContain(
      'Save the ERPNext settings again to repair it.',
    )
    expect(host.querySelector('[data-empty]')).toBeNull()
  })

  it.each([
    ['CRM Lead', {}, 'Create a quotation from this lead to see it here.'],
    [
      'CRM Deal',
      { 'CRM Deal': { create: true } },
      'Create a quotation from this deal to see it here.',
    ],
    [
      'CRM Deal',
      { 'CRM Deal': { create: false } },
      'The quotations made on the lead of this deal appear here.',
    ],
  ])('explains the empty tab of %s', async (doctype, gates, text) => {
    quotationGates.value = gates
    const resource = mount({ doctype, docname: 'X-1' })
    resource.data = []
    await nextTick()
    expect(host.querySelector('[data-empty]').getAttribute('data-empty')).toBe(
      text,
    )
  })

  it('reloads on a realtime event of its own record only', () => {
    const resource = mount({ doctype: 'CRM Lead', docname: 'LEAD-1' })
    const handler = socket.on.mock.calls.find(
      ([event]) => event === 'crm_quotation_update',
    )[1]
    handler({ crm_lead: 'LEAD-2' })
    handler({ crm_deal: 'LEAD-1' })
    handler(undefined)
    expect(resource.reload).not.toHaveBeenCalled()
    handler({ crm_lead: 'LEAD-1' })
    expect(resource.reload).toHaveBeenCalledTimes(1)
  })

  it('a deal listens to the deal key and stops listening when it goes away', () => {
    const resource = mountDeal()
    const handler = socket.on.mock.calls[0][1]
    handler({ crm_lead: 'DEAL-1' })
    expect(resource.reload).not.toHaveBeenCalled()
    handler({ crm_deal: 'DEAL-1' })
    expect(resource.reload).toHaveBeenCalledTimes(1)
    app.unmount()
    app = null
    expect(socket.off).toHaveBeenCalledWith('crm_quotation_update', handler)
  })
})

function mountDeal() {
  return mount({ doctype: 'CRM Deal', docname: 'DEAL-1' })
}
