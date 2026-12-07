import { computed, ref } from 'vue'

// FCRM Settings "converted_leads_in_list": "Hide" (default, standard CRM) or "Show". The server puts it
// in the page boot; the Settings dialog updates it, so a change shows on the next visit to the list
// without a reload. Anything but "Show" means hide.
export const showConvertedLeads = ref(window.converted_leads_in_list === 'Show')

export function setConvertedLeadsInList(value) {
  showConvertedLeads.value = value === 'Show'
}

/** Filters the lead list and kanban always start with: Hide keeps converted leads out. */
export function leadListFilters(show) {
  return show ? {} : { converted: 0 }
}

export const defaultLeadListFilters = computed(() =>
  leadListFilters(showConvertedLeads.value),
)
