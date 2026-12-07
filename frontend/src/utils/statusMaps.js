import { parseColor } from '@/utils'

// Status maps are derived from the fetched list, never accumulated: a status that
// was renamed or deleted must disappear when the list is refreshed (cached list
// + fresh list used to be merged, which doubled the entries in the dropdown).

export function presentStatuses(statuses) {
  if (!Array.isArray(statuses)) return []
  return statuses
    .filter((status) => status?.name)
    .map((status) => ({ ...status, color: parseColor(status.color) }))
}

export function statusMapByName(statuses) {
  let map = {}
  for (let status of statuses || []) {
    map[status.name] = status
  }
  return map
}

// A status can vanish (deleted, renamed in another tab, stale record) while a
// record still carries its name: callers read .color/.type without a guard.
export function neutralStatus(name) {
  return {
    name: name ?? '',
    color: parseColor('gray'),
    position: 0,
    type: 'Open',
  }
}
