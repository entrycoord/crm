import { reactive } from 'vue'
import { call } from 'frappe-ui'

// Which contact rows can carry a label: FCRM Settings "show_contact_labels" is on and the `label`
// field exists on Contact Email / Contact Phone. Decided by the server; off until it answers, and
// off when the request fails, so the screens never offer a label that cannot be saved.
export const contactLabelSupport = reactive({ email: false, phone: false })

let request = null

export function loadContactLabelSupport() {
  request ??= call('crm.api.contact.get_label_support')
    .then((support) => {
      contactLabelSupport.email = Boolean(support?.email)
      contactLabelSupport.phone = Boolean(support?.phone)
    })
    .catch((error) => {
      console.warn('Contact labels are off, the support check failed', error)
    })
  return request
}

export async function saveContactLabel(contact, field, value, label) {
  return call('crm.api.contact.set_label', { contact, field, value, label })
}
