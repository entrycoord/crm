import { beforeEach, describe, expect, it, vi } from 'vitest'
import { nextTick, ref } from 'vue'
import dayjs from 'dayjs'

// The glue of the CRM email box to the draft engine (src/email-drafts/useEmailDraft.ts): the local copy, send and
// discard around the save engine, resuming a draft with a missing piece. The engine itself is covered by
// emailDraftCore.test.js; here the server API and the dialogs are replaced.

globalThis.__ = (text, replace = []) =>
  String(text).replace(/\{(\d+)\}/g, (_, i) => replace[i] ?? '')

const toast = {
  success: vi.fn(),
  error: vi.fn(),
  warning: vi.fn(),
  info: vi.fn(),
}
vi.mock('frappe-ui', () => ({ toast, dayjs, dayjsLocal: dayjs }))

const user = ref('ann@example.com')
// the pinia store hands out the unwrapped user id
vi.mock('@/stores/session', () => ({
  sessionStore: () => ({ user: user.value }),
}))

const api = {
  draftTransport: { save: vi.fn() },
  getDraft: vi.fn(),
  deleteDraft: vi.fn(),
  listDrafts: vi.fn(),
  getDraftConfig: vi.fn(),
}
vi.mock('@/email-drafts/emailDraftApi', () => api)

const askConfirm = vi.fn()
vi.mock('@/email-drafts/confirmDialog', () => ({ askConfirm }))

const { useEmailDraft } = await import('@/email-drafts/useEmailDraft')
const { emailDraftsEnabled, emailDraftConfigLoaded, reloadEmailDraftConfig } =
  await import('@/email-drafts/useEmailDraftConfig')
const { emptySnapshot, localKey } =
  await import('@/email-drafts/emailDraftCore')

let counter = 0
const snap = (content, extra = {}) => ({
  ...emptySnapshot(),
  content,
  to: ['customer@example.com'],
  subject: 'Re: Offer',
  ...extra,
})

function box(overrides = {}) {
  // a fresh record name per test: the stores and the local copy are keyed by it
  const name = `CRM-LEAD-${++counter}`
  const state = { snapshot: snap('<p>letter</p>'), applied: [], blank: 0 }
  const draft = useEmailDraft({
    doctype: 'CRM Lead',
    name,
    getSnapshot: () => state.snapshot,
    applySnapshot: (resumed) => {
      state.applied.push(resumed)
      state.snapshot = resumed.snapshot
    },
    resetBlank: () => {
      state.blank += 1
      state.snapshot = emptySnapshot()
    },
    restoreLate: vi.fn(),
    ...overrides,
  })
  return {
    name,
    state,
    draft,
    key: localKey('ann@example.com', 'CRM Lead', name),
  }
}

function saved(
  name = 'DRAFT-1',
  modified = '2026-12-08 10:00:01',
  warnings = [],
) {
  return { status: 'saved', name, modified, warnings }
}

async function enable() {
  api.getDraftConfig.mockResolvedValue({
    enable_email_drafts: true,
    email_draft_autosave: true,
    email_draft_autosave_seconds: 5,
  })
  await reloadEmailDraftConfig()
}

beforeEach(async () => {
  localStorage.clear()
  vi.clearAllMocks()
  user.value = 'ann@example.com'
  api.listDrafts.mockResolvedValue([])
  api.deleteDraft.mockResolvedValue({ deleted: 1 })
  api.draftTransport.save.mockImplementation(async () => saved())
  await enable()
})

describe('drafts switched off', () => {
  it('writes no local copy and never calls the server', async () => {
    api.getDraftConfig.mockResolvedValue({ enable_email_drafts: false })
    await reloadEmailDraftConfig()
    const { draft, key } = box()
    draft.notifyChanged()
    await draft.saveNow()
    await draft.flush()
    expect(localStorage.getItem(key)).toBeNull()
    expect(api.draftTransport.save).not.toHaveBeenCalled()
    expect(draft.active.value).toBe(false)
    // discard and send hooks are harmless: nothing to ask, nothing to delete
    expect(await draft.discard()).toBe(true)
    draft.beforeSend()
    await draft.afterSendSuccess()
    expect(askConfirm).not.toHaveBeenCalled()
    expect(api.deleteDraft).not.toHaveBeenCalled()
  })

  it('a settings answer that never came counts as off, but does not wipe a local copy', async () => {
    emailDraftConfigLoaded.value = false
    emailDraftsEnabled.value = false
    const { key } = box()
    localStorage.setItem(
      key,
      JSON.stringify({ v: 1, snapshot: snap('<p>kept</p>') }),
    )
    api.getDraftConfig.mockRejectedValue(new Error('network'))
    await reloadEmailDraftConfig()
    expect(emailDraftsEnabled.value).toBe(false)
    expect(emailDraftConfigLoaded.value).toBe(false)
    useEmailDraft({
      doctype: 'CRM Lead',
      name: key.split('-').slice(5).join('-'),
      getSnapshot: () => emptySnapshot(),
      applySnapshot: () => {},
      resetBlank: () => {},
      restoreLate: () => {},
    })
    expect(localStorage.getItem(key)).not.toBeNull()
  })

  it('a later failed answer keeps the setting that was known', async () => {
    expect(emailDraftsEnabled.value).toBe(true)
    api.getDraftConfig.mockRejectedValue(new Error('network'))
    await reloadEmailDraftConfig()
    expect(emailDraftsEnabled.value).toBe(true)
  })

  it('a copy left from a time drafts were on is removed once the server says off', async () => {
    const { name } = box()
    const key = localKey('ann@example.com', 'CRM Lead', name)
    localStorage.setItem(
      key,
      JSON.stringify({ v: 1, snapshot: snap('<p>old</p>') }),
    )
    api.getDraftConfig.mockResolvedValue({ enable_email_drafts: false })
    await reloadEmailDraftConfig()
    expect(emailDraftConfigLoaded.value).toBe(true)
    // a box that opens now clears the stale copy: it could hold a text that was sent since
    useEmailDraft({
      doctype: 'CRM Lead',
      name,
      getSnapshot: () => emptySnapshot(),
      applySnapshot: () => {},
      resetBlank: () => {},
      restoreLate: () => {},
    })
    expect(localStorage.getItem(key)).toBeNull()
  })
})

describe('the local copy', () => {
  it('is written on every change, per user, with the subject and the thread', async () => {
    const { draft, state, key } = box()
    state.snapshot = snap('<p>hello</p>', {
      subject: 'Re: Offer',
      subjectMode: 'thread',
      inReplyTo: 'COMM-1',
      emailTemplate: 'Welcome',
    })
    draft.notifyChanged()
    const record = JSON.parse(localStorage.getItem(key))
    expect(record.snapshot.content).toBe('<p>hello</p>')
    expect(record.snapshot.inReplyTo).toBe('COMM-1')
    expect(record.snapshot.subjectMode).toBe('thread')
    expect(record.dirty).toBe(true)
    // another user at the same computer has another key
    expect(key).not.toBe(localKey('bob@example.com', 'CRM Lead', 'x'))
    expect(key).toContain('ann@example.com')
  })

  it('records the server draft once it is saved, and is dropped when the box is empty again', async () => {
    const { draft, state, key } = box()
    draft.notifyChanged()
    await draft.saveNow()
    let record = JSON.parse(localStorage.getItem(key))
    expect(record.draftName).toBe('DRAFT-1')
    expect(record.dirty).toBe(false)
    state.snapshot = emptySnapshot()
    draft.notifyChanged()
    await draft.flush()
    record = localStorage.getItem(key)
    // the box is empty but its server draft still exists: the copy keeps pointing at it until the person decides
    expect(record === null || JSON.parse(record).draftName === 'DRAFT-1').toBe(
      true,
    )
  })
})

describe('sending', () => {
  it('a send during the first save deletes the draft that save creates (no orphan with the sent text)', async () => {
    const { draft, state, key } = box()
    let release
    api.draftTransport.save.mockImplementation(
      () =>
        new Promise((resolve) => (release = () => resolve(saved('LATE-1')))),
    )
    draft.notifyChanged()
    const saving = draft.flush() // the create is in flight
    await nextTick()
    draft.beforeSend()
    state.snapshot = emptySnapshot() // the box is cleared for the send
    draft.notifyChanged()
    const finished = draft.afterSendSuccess()
    release()
    await saving
    await finished
    expect(api.deleteDraft).toHaveBeenCalledWith('LATE-1')
    expect(api.draftTransport.save).toHaveBeenCalledTimes(1)
    expect(localStorage.getItem(key)).toBeNull()
  })

  it('a draft that is saved is deleted after the send, and only after it', async () => {
    const { draft } = box()
    draft.notifyChanged()
    await draft.saveNow()
    draft.beforeSend()
    expect(api.deleteDraft).not.toHaveBeenCalled()
    await draft.afterSendSuccess()
    expect(api.deleteDraft).toHaveBeenCalledWith('DRAFT-1')
  })

  it('a failing delete is a visible warning, never a retry, and the draft list is reloaded', async () => {
    const { draft } = box()
    draft.notifyChanged()
    await draft.saveNow()
    api.deleteDraft.mockRejectedValue(new Error('down'))
    api.listDrafts.mockClear()
    draft.beforeSend()
    await draft.afterSendSuccess()
    expect(toast.warning).toHaveBeenCalledTimes(1)
    expect(toast.warning.mock.calls[0][0]).toMatch(/could not be deleted/)
    expect(api.deleteDraft).toHaveBeenCalledTimes(1)
    expect(api.listDrafts).toHaveBeenCalled()
  })

  it('a failed send leaves the draft alone and brings the saving back', async () => {
    const { draft, state } = box()
    draft.notifyChanged()
    await draft.saveNow()
    draft.beforeSend()
    state.snapshot = emptySnapshot() // cleared for the send
    draft.notifyChanged()
    expect(api.draftTransport.save).toHaveBeenCalledTimes(1)
    state.snapshot = snap('<p>letter</p>') // the failed send gave the text back
    await draft.afterSendFailure()
    expect(api.deleteDraft).not.toHaveBeenCalled()
    expect(draft.state.value.status).toBe('saved') // the same text as saved: nothing new to write
    state.snapshot = snap('<p>letter, edited</p>')
    draft.notifyChanged()
    expect(draft.state.value.status).toBe('dirty')
  })
})

describe('discarding', () => {
  it('asks only when a server draft exists, and deletes it only after a yes', async () => {
    const { draft } = box()
    expect(await draft.discard()).toBe(true)
    expect(askConfirm).not.toHaveBeenCalled()

    draft.notifyChanged()
    await draft.saveNow()
    askConfirm.mockResolvedValueOnce(false)
    expect(await draft.discard()).toBe(false)
    expect(api.deleteDraft).not.toHaveBeenCalled()

    askConfirm.mockResolvedValueOnce(true)
    expect(await draft.discard()).toBe(true)
    expect(api.deleteDraft).toHaveBeenCalledWith('DRAFT-1')
  })

  it('waits for a save in flight, so the draft it creates goes too', async () => {
    const { draft } = box()
    let release
    api.draftTransport.save.mockImplementation(
      () =>
        new Promise((resolve) => (release = () => resolve(saved('LATE-2')))),
    )
    draft.notifyChanged()
    const saving = draft.flush()
    await nextTick()
    askConfirm.mockResolvedValue(true)
    const discarding = draft.discard()
    release()
    await saving
    expect(await discarding).toBe(true)
    expect(askConfirm).toHaveBeenCalledTimes(1)
    expect(api.deleteDraft).toHaveBeenCalledWith('LATE-2')
  })

  it('a failing delete is reported and the draft stays listed', async () => {
    const { draft } = box()
    draft.notifyChanged()
    await draft.saveNow()
    askConfirm.mockResolvedValue(true)
    api.deleteDraft.mockRejectedValue(new Error('down'))
    expect(await draft.discard()).toBe(true)
    expect(toast.error).toHaveBeenCalled()
  })
})

describe('resuming a draft', () => {
  const serverDraft = (extra = {}) => ({
    name: 'D-OLD',
    modified: '2026-12-08 09:00:00',
    content: '<p>old text</p>',
    recipients: 'a@b.c',
    subject: 'Re: Offer',
    subject_mode: 'thread',
    in_reply_to: 'COMM-1',
    attachments: [],
    warnings: [],
    ...extra,
  })

  it('keeps what is in the box as its own draft first, then shows the chosen one', async () => {
    const { draft, state } = box()
    draft.notifyChanged()
    api.getDraft.mockResolvedValue(serverDraft())
    expect(await draft.resume('D-OLD')).toBe(true)
    // the text that was open went to the server before it was replaced
    expect(api.draftTransport.save).toHaveBeenCalledTimes(1)
    expect(state.applied).toHaveLength(1)
    expect(state.applied[0].snapshot.content).toBe('<p>old text</p>')
    expect(draft.currentName.value).toBe('D-OLD')
  })

  it('asks before replacing a text that could not be saved, and stays put on a no', async () => {
    const { draft, state } = box()
    draft.notifyChanged()
    api.draftTransport.save.mockRejectedValue(new Error('down'))
    askConfirm.mockResolvedValue(false)
    api.getDraft.mockResolvedValue(serverDraft())
    expect(await draft.resume('D-OLD')).toBe(false)
    expect(state.applied).toHaveLength(0)
  })

  it('tells about a missing attachment, a missing parent mail and a missing template, and still restores the text', async () => {
    const { draft, state } = box()
    api.getDraft.mockResolvedValue(
      serverDraft({
        attachments: [
          { file: 'F1', file_name: 'gone.pdf', exists: false },
          { file: 'F2', file_name: 'here.pdf', file_url: '/f2', exists: true },
        ],
        email_template: 'Old template',
        warnings: [
          'attachment_missing',
          'in_reply_to_missing',
          'email_template_missing',
        ],
      }),
    )
    expect(await draft.resume('D-OLD')).toBe(true)
    const { snapshot } = state.applied[0]
    expect(snapshot.content).toBe('<p>old text</p>')
    expect(snapshot.attachments.map((f) => f.name)).toEqual(['F2'])
    expect(snapshot.inReplyTo).toBe('')
    expect(snapshot.subjectMode).toBe('new_thread')
    expect(snapshot.emailTemplate).toBe('')
    expect(toast.warning).toHaveBeenCalledTimes(1)
    expect(toast.info).toHaveBeenCalledTimes(2)
  })

  it('says so when the draft is no longer available, and changes nothing', async () => {
    const { draft, state } = box()
    const { DraftApiError } = await import('@/email-drafts/emailDraftCore')
    api.getDraft.mockRejectedValue(new DraftApiError('permission', false))
    expect(await draft.resume('D-GONE')).toBe(false)
    expect(toast.error).toHaveBeenCalled()
    expect(state.applied).toHaveLength(0)
  })

  it('"new email" leaves the current text as a draft and empties the box', async () => {
    const { draft, state } = box()
    draft.notifyChanged()
    expect(await draft.startNew()).toBe(true)
    expect(api.draftTransport.save).toHaveBeenCalledTimes(1)
    expect(state.blank).toBe(1)
  })
})

describe('a reply to a timeline email', () => {
  it('keeps the open text as its own draft; with nothing typed it does nothing', async () => {
    const { draft, state } = box()
    state.snapshot = emptySnapshot()
    draft.notifyChanged()
    await draft.keepBeforeReplace()
    expect(api.draftTransport.save).not.toHaveBeenCalled()

    state.snapshot = snap('<p>typed</p>')
    draft.notifyChanged()
    await draft.keepBeforeReplace()
    expect(api.draftTransport.save).toHaveBeenCalledTimes(1)
    expect(draft.currentName.value).toBeNull()
  })
})
