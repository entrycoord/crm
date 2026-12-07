import IndicatorIcon from '@/components/Icons/IndicatorIcon.vue'
import { getSocket } from '@/socket'
import {
  neutralStatus,
  presentStatuses,
  statusMapByName,
} from '@/utils/statusMaps'
import { statusFilterLabel } from '@/components/ConditionsFilter/statusFilter'
import { defineStore } from 'pinia'
import { useTelemetry } from '@framework/ui/telemetry'
import { createListResource, deleteLocal } from 'frappe-ui'
import { computed, h } from 'vue'

// Cache keys of the earlier versions of this store. Their IndexedDB entries
// carried the pre-rename status list and were merged into the new one.
const LEGACY_CACHE_KEYS = [
  'lead-statuses',
  'deal-statuses',
  'communication-statuses',
]

function purgeLegacyCache() {
  LEGACY_CACHE_KEYS.forEach((key) => {
    try {
      // frappe-ui stores list caches under JSON.stringify([cacheKey])
      Promise.resolve(deleteLocal(JSON.stringify([key]))).catch(() => {})
    } catch {
      // no IndexedDB (private mode): nothing to purge
    }
  })
}

export const STATUSES_UPDATED_EVENT = 'crm_statuses_updated'

export const statusesStore = defineStore('crm-statuses', () => {
  const { capture } = useTelemetry()
  purgeLegacyCache()

  const leadStatuses = createListResource({
    doctype: 'CRM Lead Status',
    fields: ['name', 'color', 'position', 'type'],
    orderBy: 'position asc',
    cache: 'crm-lead-statuses',
    initialData: [],
    auto: true,
    transform: presentStatuses,
  })

  const dealStatuses = createListResource({
    doctype: 'CRM Deal Status',
    fields: ['name', 'color', 'position', 'type'],
    orderBy: 'position asc',
    cache: 'crm-deal-statuses',
    initialData: [],
    auto: true,
    transform: presentStatuses,
  })

  const communicationStatuses = createListResource({
    doctype: 'CRM Communication Status',
    fields: ['name'],
    cache: 'crm-communication-statuses',
    initialData: [],
    auto: true,
    transform: (statuses) => (Array.isArray(statuses) ? statuses : []),
  })

  const leadStatusesByName = computed(() => statusMapByName(leadStatuses.data))
  const dealStatusesByName = computed(() => statusMapByName(dealStatuses.data))
  const communicationStatusesByName = computed(() =>
    statusMapByName(communicationStatuses.data),
  )

  // other users change the lists while this tab is open
  const resourceByDoctype = {
    'CRM Lead Status': leadStatuses,
    'CRM Deal Status': dealStatuses,
    'CRM Communication Status': communicationStatuses,
  }
  function reloadStatuses(doctype) {
    const targets = doctype
      ? [resourceByDoctype[doctype]]
      : Object.values(resourceByDoctype)
    targets.forEach((resource) => resource?.reload?.())
  }
  const socket = getSocket()
  if (socket) {
    socket.on(STATUSES_UPDATED_EVENT, (data) => reloadStatuses(data?.doctype))
    // events sent while the tab was offline are lost
    socket.io?.on('reconnect', () => reloadStatuses())
  }

  function lookup(map, resource, name) {
    if (!name) {
      name = resource.data?.[0]?.name
    }
    return map.value[name] || neutralStatus(name)
  }

  function getLeadStatus(name) {
    return lookup(leadStatusesByName, leadStatuses, name)
  }

  function getDealStatus(name) {
    return lookup(dealStatusesByName, dealStatuses, name)
  }

  function getCommunicationStatus(name) {
    if (!name) {
      name = communicationStatuses.data?.[0]?.name
    }
    return communicationStatusesByName.value[name]
  }

  function statusOptions(doctype, statuses = [], triggerStatusChange = null) {
    let statusesByName =
      doctype == 'deal' ? dealStatusesByName.value : leadStatusesByName.value

    if (statuses?.length) {
      statusesByName = statuses.reduce((acc, status) => {
        acc[status] = statusesByName[status] || neutralStatus(status)
        return acc
      }, {})
    }

    let statusDoctype = doctype == 'deal' ? 'CRM Deal Status' : 'CRM Lead Status'

    let options = []
    for (const status in statusesByName) {
      options.push({
        label: statusFilterLabel(statusDoctype, status, __),
        value: status,
        icon: () => h(IndicatorIcon, { class: statusesByName[status]?.color }),
        onClick: async () => {
          await triggerStatusChange?.(status)
          capture('status_changed', { doctype, status })
        },
      })
    }
    return options
  }

  return {
    leadStatuses,
    dealStatuses,
    communicationStatuses,
    getLeadStatus,
    getDealStatus,
    getCommunicationStatus,
    statusOptions,
    reloadStatuses,
  }
})
