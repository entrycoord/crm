// The Convert to Deal button of a lead: blocked with a reason whenever convert_to_deal would refuse.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { reactive } from 'vue'

vi.mock('frappe-ui', () => ({ createResource: vi.fn() }))

import { createResource } from 'frappe-ui'
import { useLeadConversionBlock } from '@/composables/leadConversion'

const resource = reactive({ data: undefined })
createResource.mockReturnValue(resource)

describe('useLeadConversionBlock', () => {
  afterEach(() => (resource.data = undefined))

  it('asks the server about the lead and leaves an open lead convertible', () => {
    const blocked = useLeadConversionBlock('CRM-LEAD-1', () => false)
    expect(createResource).toHaveBeenCalledWith({
      url: 'crm.fcrm.doctype.crm_lead.crm_lead.is_converted_to_deal',
      params: { lead: 'CRM-LEAD-1' },
      auto: true,
    })
    expect(blocked.value).toBe('')
  })

  it('blocks a converted lead, also when it is lost', () => {
    const blocked = useLeadConversionBlock('CRM-LEAD-1', () => true)
    expect(blocked.value).toBe('Cannot convert a lost lead to deal')
    resource.data = true
    expect(blocked.value).toBe('This lead is already converted to a deal')
  })
})
