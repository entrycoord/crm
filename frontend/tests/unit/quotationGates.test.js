import { beforeEach, describe, expect, it, vi } from 'vitest'

const created = []
vi.mock('frappe-ui', () => ({
  createResource: (options) => {
    const resource = { ...options, reload: vi.fn() }
    created.push(resource)
    return resource
  },
}))

const gates = await import('@/composables/erpnext')

describe('quotation gates', () => {
  beforeEach(() => {
    gates.quotationGates.value = {}
  })

  it('asks the server for both gates once, at import', () => {
    expect(created).toHaveLength(1)
    expect(created[0].url).toMatch(/erpnext_crm_settings\.get_quotation_gates$/)
    expect(created[0].auto).toBe(true)
  })

  it('shows nothing until the server has answered', () => {
    expect(gates.canViewQuotations.value).toBe(false)
    expect(gates.canViewLeadQuotations.value).toBe(false)
  })

  it('splits the answer into the deal tab and the lead tab', () => {
    created[0].onSuccess({
      'CRM Deal': { view: true, create: false, problem: null },
      'CRM Lead': { view: false, create: false, problem: null },
    })
    expect(gates.canViewQuotations.value).toBe(true)
    expect(gates.canViewLeadQuotations.value).toBe(false)
    created[0].onSuccess({ 'CRM Lead': { view: true } })
    expect(gates.canViewLeadQuotations.value).toBe(true)
    expect(gates.canViewQuotations.value).toBe(false)
  })

  it('an empty or missing answer hides both tabs', () => {
    created[0].onSuccess(null)
    expect(gates.canViewQuotations.value).toBe(false)
    expect(gates.canViewLeadQuotations.value).toBe(false)
  })

  it('can be asked again after the settings changed', () => {
    gates.reloadQuotationGates()
    expect(created[0].reload).toHaveBeenCalled()
  })
})
