import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { reactive } from 'vue'

const resources = {}
const listeners = {}
const reconnectListeners = []
const deleteLocal = vi.fn(() => Promise.resolve())

vi.mock('frappe-ui', async (importOriginal) => ({
  ...(await importOriginal()),
  createListResource: (options) => {
    const resource = reactive({
      data: options.initialData || [],
      reload: vi.fn(),
      options,
    })
    // frappe-ui runs transform on every setData (cache and network)
    resource.setData = (rows) => {
      resource.data = options.transform(rows)
    }
    resources[options.doctype] = resource
    return resource
  },
  deleteLocal: (...args) => deleteLocal(...args),
}))

vi.mock('@framework/ui/telemetry', () => ({
  useTelemetry: () => ({ capture: vi.fn() }),
}))

vi.mock('@/socket', () => ({
  getSocket: () => ({
    on: (event, fn) => (listeners[event] = fn),
    io: { on: (event, fn) => reconnectListeners.push(fn) },
  }),
}))

import { statusesStore, STATUSES_UPDATED_EVENT } from '@/stores/statuses'

const row = (name, color = 'blue', type = 'Open') => ({
  name,
  color,
  type,
  position: 1,
})

describe('statuses store', () => {
  let store
  beforeEach(() => {
    setActivePinia(createPinia())
    reconnectListeners.length = 0
    deleteLocal.mockClear()
    store = statusesStore()
  })

  const optionValues = (doctype) =>
    store.statusOptions(doctype).map((option) => option.value)

  it('stale cached list + fresh list shows only the fresh statuses', () => {
    const old = Array.from({ length: 8 }, (_, i) => row(`Old ${i}`))
    resources['CRM Lead Status'].setData(old)
    expect(optionValues('lead')).toHaveLength(8)

    resources['CRM Lead Status'].setData(
      ['New', 'Sent', 'Won', 'Lost', 'Junk'].map((name) => row(name)),
    )
    expect(optionValues('lead')).toEqual(['New', 'Sent', 'Won', 'Lost', 'Junk'])
  })

  it('a deleted status disappears from the deal options', () => {
    resources['CRM Deal Status'].setData([row('A'), row('B')])
    resources['CRM Deal Status'].setData([row('A')])
    expect(optionValues('deal')).toEqual(['A'])
  })

  it('does not parse the colour twice when the same rows come in again', () => {
    const rows = [row('A', 'green')]
    resources['CRM Lead Status'].setData(rows)
    const first = store.getLeadStatus('A').color
    resources['CRM Lead Status'].setData(rows)
    expect(store.getLeadStatus('A').color).toBe(first)
    expect(first).toBe('!text-ink-green-7')
  })

  it('an unknown or removed status gets a neutral value instead of throwing', () => {
    resources['CRM Lead Status'].setData([row('A')])
    const unknown = store.getLeadStatus('Gone')
    expect(unknown.color).toBe('!text-ink-gray-7')
    expect(unknown.type).toBe('Open')
    expect(store.getDealStatus('Gone').type).toBe('Open')
  })

  it('no name falls back to the first status, and to neutral on an empty list', () => {
    expect(store.getLeadStatus().type).toBe('Open')
    resources['CRM Lead Status'].setData([row('First', 'red', 'Lost')])
    expect(store.getLeadStatus().type).toBe('Lost')
  })

  it('a broken response keeps the dropdown empty-safe', () => {
    resources['CRM Lead Status'].setData(null)
    expect(optionValues('lead')).toEqual([])
  })

  it('custom status subset keeps unknown names as neutral options', () => {
    resources['CRM Lead Status'].setData([row('A')])
    const options = store.statusOptions('lead', ['A', 'Gone'])
    expect(options.map((o) => o.value)).toEqual(['A', 'Gone'])
  })

  it('reloads the matching list on the realtime event', () => {
    listeners[STATUSES_UPDATED_EVENT]({ doctype: 'CRM Deal Status' })
    expect(resources['CRM Deal Status'].reload).toHaveBeenCalledTimes(1)
    expect(resources['CRM Lead Status'].reload).not.toHaveBeenCalled()
  })

  it('reloads every list when the event has no doctype and after reconnecting', () => {
    listeners[STATUSES_UPDATED_EVENT]({})
    reconnectListeners.forEach((fn) => fn())
    for (const doctype of Object.keys(resources)) {
      expect(resources[doctype].reload).toHaveBeenCalledTimes(2)
    }
  })

  it('purges the legacy IndexedDB cache keys', () => {
    expect(deleteLocal).toHaveBeenCalledWith('["lead-statuses"]')
    expect(deleteLocal).toHaveBeenCalledWith('["deal-statuses"]')
  })
})
