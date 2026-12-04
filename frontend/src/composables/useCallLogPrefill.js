import { ref } from 'vue'
import { call } from 'frappe-ui'

// FCRM Settings "prefill_call_log", decided by the server: off when the switch is off or gone, and
// off until the server answers or when the request fails.
export const callLogPrefillEnabled = ref(false)

let request = null

export function loadCallLogPrefillSetting() {
  request ??= call('crm.api.call_log.get_prefill_enabled')
    .then((enabled) => {
      callLogPrefillEnabled.value = Boolean(enabled)
    })
    .catch((error) => {
      console.warn('Call log prefill is off, the setting check failed', error)
    })
  return request
}

// Server query that finds users by name, email or phone; used by the user pickers of a call log.
export const CALL_LOG_USER_QUERY = 'crm.api.call_log.search_users'
