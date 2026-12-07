import { reactive } from 'vue'
import { listDrafts, type DraftListItem } from './emailDraftApi'

/** The drafts of one lead or deal (and, on a deal, those of its lead), shared by the email box, its badge and the popup. */
export interface RecordDrafts {
  items: DraftListItem[]
  loading: boolean
  /** The last load failed; `items` is the last good list. */
  failed: boolean
  reload(): Promise<void>
  remove(name: string): void
}

const stores = new Map<string, RecordDrafts>()

export function useRecordDrafts(doctype: string, name: string): RecordDrafts {
  const key = `${doctype}:${name}`
  let store = stores.get(key)
  if (store) return store
  let running: Promise<void> | null = null
  let again = false
  store = reactive<RecordDrafts>({
    items: [],
    loading: false,
    failed: false,
    // one request at a time; a reload asked for meanwhile runs once more afterwards
    reload() {
      if (running) {
        again = true
        return running
      }
      store!.loading = true
      running = listDrafts(doctype, name)
        .then((items) => {
          store!.items = items
          store!.failed = false
        })
        .catch((error) => {
          store!.failed = true
          console.warn('Email drafts could not be listed', error)
        })
        .finally(async () => {
          store!.loading = false
          running = null
          if (again) {
            again = false
            await store!.reload()
          }
        })
      return running
    },
    remove(draftName: string) {
      store!.items = store!.items.filter((item) => item.name !== draftName)
    },
  }) as RecordDrafts
  stores.set(key, store)
  return store
}
