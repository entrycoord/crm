import { createResource } from 'frappe-ui'
import { ref } from 'vue'

// Whether the Copy action of the lead page is switched on (FCRM Settings) for this user
export const canCopyLead = ref(false)

const resource = createResource({
  url: 'crm.api.lead_copy.can_copy_lead',
  cache: 'Can Copy Lead',
  auto: true,
  onSuccess: (data) => {
    canCopyLead.value = Boolean(data)
  },
})

// Ask the server again (after the setting changed)
export function reloadCanCopyLead() {
  return resource.reload()
}
