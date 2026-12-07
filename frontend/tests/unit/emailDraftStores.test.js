import { beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick } from 'vue'

// The per-record draft list store and the yes/no dialog of the email draft interface.

globalThis.__ = (text) => String(text)

const listDrafts = vi.fn()
vi.mock('@/email-drafts/emailDraftApi', () => ({ listDrafts }))

const dialogs = []
vi.mock('@/utils/dialogs', () => ({
  createDialog: (options) => {
    // the real one flips `show` on the (reactive) options: false first, true on the next tick, false when dismissed
    options.show = false
    dialogs.push(options)
    setTimeout(() => (options.show = true), 0)
  },
}))

const { useRecordDrafts } = await import('@/email-drafts/useRecordDrafts')
const { askConfirm } = await import('@/email-drafts/confirmDialog')

let counter = 0
const record = () => `L-${++counter}`
const wait = () => new Promise((resolve) => setTimeout(resolve, 5))

beforeEach(() => {
  vi.clearAllMocks()
  dialogs.length = 0
})

describe('useRecordDrafts', () => {
  it('is one store per record, loads one request at a time and coalesces a reload asked meanwhile', async () => {
    const name = record()
    const pending = []
    listDrafts.mockImplementation(
      () => new Promise((resolve) => pending.push(resolve)),
    )
    const store = useRecordDrafts('CRM Lead', name)
    expect(useRecordDrafts('CRM Lead', name)).toBe(store)
    expect(useRecordDrafts('CRM Deal', name)).not.toBe(store)
    const first = store.reload()
    store.reload()
    store.reload()
    expect(listDrafts).toHaveBeenCalledTimes(1)
    expect(store.loading).toBe(true)
    pending[0]([{ name: 'D1' }])
    await wait()
    // the reloads asked for meanwhile ran once more, together
    expect(listDrafts).toHaveBeenCalledTimes(2)
    pending[1]([{ name: 'D1' }, { name: 'D2' }])
    await first
    expect(store.items).toEqual([{ name: 'D1' }, { name: 'D2' }])
    expect(store.loading).toBe(false)
  })

  it('a failed load keeps the last good list and says so', async () => {
    const store = useRecordDrafts('CRM Lead', record())
    listDrafts.mockResolvedValueOnce([{ name: 'D1' }])
    await store.reload()
    listDrafts.mockRejectedValueOnce(new Error('down'))
    await store.reload()
    expect(store.failed).toBe(true)
    expect(store.items).toEqual([{ name: 'D1' }])
    expect(store.loading).toBe(false)
  })

  it('remove drops a draft from the list at once', async () => {
    const store = useRecordDrafts('CRM Lead', record())
    listDrafts.mockResolvedValueOnce([{ name: 'D1' }, { name: 'D2' }])
    await store.reload()
    store.remove('D1')
    expect(store.items).toEqual([{ name: 'D2' }])
  })
})

describe('askConfirm', () => {
  const ask = () =>
    askConfirm({
      title: 'Delete?',
      message: 'Sure?',
      confirmLabel: 'Delete',
      confirmIcon: 'lucide-trash-2',
      theme: 'red',
    })
  const clickAction = (index) => {
    const close = vi.fn()
    dialogs[0].actions[index].onClick({ close })
    return close
  }

  it('gives both buttons an icon and answers yes or no', async () => {
    const yes = ask()
    const [dialog] = dialogs
    expect(dialog.actions.map((a) => a.iconLeft)).toEqual([
      'lucide-x',
      'lucide-trash-2',
    ])
    expect(dialog.actions[1].theme).toBe('red')
    const close = clickAction(1)
    expect(close).toHaveBeenCalled()
    expect(await yes).toBe(true)

    dialogs.length = 0
    const no = ask()
    clickAction(0)
    expect(await no).toBe(false)
  })

  it('closing the dialog with the X, Esc or a click outside counts as no, so nobody waits for ever', async () => {
    const answer = ask()
    await wait() // the dialog opens
    expect(dialogs[0].show).toBe(true)
    dialogs[0].show = false // dismissed
    await nextTick()
    expect(await answer).toBe(false)
  })

  it('does not turn a yes into a no when the dialog closes after the button', async () => {
    const answer = ask()
    await wait()
    clickAction(1)
    dialogs[0].show = false
    await nextTick()
    expect(await answer).toBe(true)
  })
})
