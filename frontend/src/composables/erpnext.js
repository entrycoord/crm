import { createResource } from 'frappe-ui'
import { computed, ref } from 'vue'

const GATES_URL =
  'crm.fcrm.doctype.erpnext_crm_settings.erpnext_crm_settings.get_quotation_gates'

// What the Lead and Deal pages show of the quotation integration: `{ 'CRM Lead': { view, create, problem },
// 'CRM Deal': { ... } }`. `view` = the Quotations tab (whoever can read ERPNext Quotations), `create` = the
// Create Quotation button, `problem` = a half-set-up integration the tab says out loud.
export const quotationGates = ref({})

const gatesResource = createResource({
  url: GATES_URL,
  cache: 'Quotation Gates',
  auto: true,
  onSuccess: (data) => {
    quotationGates.value = data || {}
  },
})

export const canViewQuotations = computed(() =>
  Boolean(quotationGates.value['CRM Deal']?.view),
)
export const canViewLeadQuotations = computed(() =>
  Boolean(quotationGates.value['CRM Lead']?.view),
)

// Ask the server again (after the ERPNext settings changed)
export function reloadQuotationGates() {
  return gatesResource.reload()
}
