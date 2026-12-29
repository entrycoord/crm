import { createResource } from 'frappe-ui'
import { computed } from 'vue'

// Why the lead cannot be converted into a deal ('' = it can): the refusals of convert_to_deal.
export function useLeadConversionBlock(lead, isLost) {
  const converted = createResource({
    url: 'crm.fcrm.doctype.crm_lead.crm_lead.is_converted_to_deal',
    params: { lead },
    auto: true,
  })
  return computed(() => {
    if (converted.data) return __('This lead is already converted to a deal')
    return isLost() ? __('Cannot convert a lost lead to deal') : ''
  })
}
