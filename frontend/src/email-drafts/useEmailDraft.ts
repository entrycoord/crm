/**
 * Email drafts in the CRM email box: the glue between `EmailEditor.vue`, the save engine (`emailDraftCore.ts`), the
 * browser's local copy and the draft list of the record.
 *
 * The email box owns its refs and hands over four functions: `getSnapshot()` reads everything a draft keeps,
 * `applySnapshot()` puts a draft back, `resetBlank()` empties the box for a new email and `restoreLate()` brings back
 * the rest of a local copy when the setting is switched on after the box opened. Everything else (when to save, what
 * to tell the person, what a send or a discard does to the draft) lives here. The send path itself is not touched:
 * the box sends first and only then asks `afterSendSuccess()` to delete the draft.
 */
import { formatUserTime } from '@/utils/dateTime'
import { sessionStore } from '@/stores/session'
import { useEventListener } from '@vueuse/core'
import { dayjs, toast } from 'frappe-ui'
import { computed, nextTick, shallowRef, watch } from 'vue'
import { askConfirm } from './confirmDialog'
import { failureText } from './failureText'
import { deleteDraft, draftTransport, getDraft } from './emailDraftApi'
import {
  DraftApiError,
  DraftSyncController,
  fromServerDraft,
  localKey,
  parseLocalRecord,
  snapshotIsEmpty,
  type DraftSnapshot,
  type DraftSyncState,
  type LocalRecord,
  type ResumedDraft,
} from './emailDraftCore'
import {
  emailDraftAutosave,
  emailDraftAutosaveSeconds,
  emailDraftConfigLoaded,
  emailDraftsEnabled,
} from './useEmailDraftConfig'
import { useRecordDrafts } from './useRecordDrafts'

/** Names this browser tab in a conflict message ("edited in another tab"). */
const TAB_ID = Math.random().toString(36).slice(2, 10)

export interface EmailDraftOptions {
  doctype: string
  name: string
  getSnapshot: () => DraftSnapshot
  /** Put a draft into the email box (text, recipients, subject, sender, signature, attachments). */
  applySnapshot: (resumed: ResumedDraft) => void | Promise<void>
  /** An empty email box for a new email on the same record. */
  resetBlank: () => void | Promise<void>
  /** The setting was switched on after the box opened: bring back the rest of the local copy (recipients, attachments ...) if the text is still untouched. */
  restoreLate: (record: LocalRecord) => void | Promise<void>
}

export type IndicatorKind =
  'idle' | 'saved' | 'saving' | 'unsaved' | 'error' | 'conflict' | 'gone'

export interface Indicator {
  kind: IndicatorKind
  label: string
  tooltip: string
}

export function useEmailDraft(options: EmailDraftOptions) {
  const { doctype, name } = options
  const { user } = sessionStore()
  const recordDrafts = useRecordDrafts(doctype, name)

  const storageKey = localKey(String(user), doctype, name)

  const active = computed(() => emailDraftsEnabled.value)
  let latest: DraftSnapshot | null = null
  let sending = false
  let missingAttachmentToldOnce = false
  let listedName: string | null = null

  const controller = new DraftSyncController({
    transport: draftTransport,
    reference: { doctype, name },
    source: TAB_ID,
    autosave: () => ({
      enabled: emailDraftAutosave.value,
      seconds: emailDraftAutosaveSeconds.value,
    }),
    onState: (next) => {
      state.value = next
      afterStateChange(next)
    },
    onPersistentFailure: () =>
      toast.warning(
        __(
          'The draft is not saved on the server. Your text is kept in this browser.',
        ),
      ),
  })
  const state = shallowRef<DraftSyncState>(controller.state)

  // ---- the local copy ------------------------------------------------------

  /** The browser's copy of this email box, or null. */
  function readLocal(): LocalRecord | null {
    return parseLocalRecord(safeGet(storageKey))
  }

  function writeLocal() {
    // off: no copy of the whole box (the text itself is kept by the email box as it always was)
    if (!active.value || !latest) return
    const attached = active.value && !sending ? state.value.name : null
    if (!attached && snapshotIsEmpty(latest)) {
      safeRemove(storageKey)
      return
    }
    const record: LocalRecord = {
      v: 1,
      snapshot: latest,
      draftName: attached,
      baseModified: attached ? state.value.modified : null,
      dirty: active.value && !sending && controller.hasUnsavedChanges(),
      localAt: Date.now(),
    }
    safeSet(storageKey, JSON.stringify(record))
  }

  function afterStateChange(next: DraftSyncState) {
    writeLocal()
    // a draft that is new to this email box joins the list; the popup reloads the rest when it opens
    if (next.status === 'saved' && next.name && next.name !== listedName) {
      listedName = next.name
      void recordDrafts.reload()
    }
    if (next.status === 'saved' && next.warnings.includes('attachment_missing'))
      toldMissingAttachment()
  }

  function toldMissingAttachment() {
    if (missingAttachmentToldOnce) return
    missingAttachmentToldOnce = true
    toast.warning(
      __(
        'An attachment of this draft no longer exists on the server and was left out of the saved draft.',
      ),
    )
  }

  // ---- the email box tells us it changed ------------------------------------------

  function notifyChanged() {
    latest = options.getSnapshot()
    if (active.value) controller.update(latest)
    writeLocal()
  }

  /** Start (or restart, when the setting is switched on later) the server side of this email box. */
  function activate(local: LocalRecord | null) {
    latest = options.getSnapshot()
    missingAttachmentToldOnce = false
    if (local?.draftName && local.baseModified) {
      controller.attach(
        local.draftName,
        local.baseModified,
        local.snapshot,
        !local.dirty,
      )
    } else {
      controller.detach()
    }
    controller.update(latest)
    void recordDrafts.reload()
  }

  function deactivate() {
    controller.detach()
    safeRemove(storageKey)
  }

  // ---- saving ----------------------------------------------------------------------

  /** The button and Ctrl+S. Says what happened when the save did not go through. */
  async function saveNow(): Promise<void> {
    if (!active.value) return
    latest = options.getSnapshot()
    controller.update(latest)
    const result = await controller.save('Manual')
    if (result === 'nothing' && !state.value.name) {
      toast.info(__('There is nothing to save yet. Write something first.'))
    } else if (result === 'failed') {
      toast.error(
        failureText(state.value.error?.kind, state.value.error?.reason),
      )
    }
  }

  /** The email box is hidden: keep what was typed, without waiting for the idle timer. */
  async function flush(): Promise<void> {
    if (!active.value || sending) return
    latest = options.getSnapshot()
    controller.update(latest)
    if (controller.hasUnsavedChanges()) await controller.save('Auto')
  }

  function leave() {
    if (!active.value || sending) return
    latest = options.getSnapshot()
    controller.update(latest)
    void controller.flushOnLeave()
  }
  useEventListener(document, 'visibilitychange', () => {
    if (document.visibilityState === 'hidden') leave()
  })
  useEventListener(window, 'pagehide', leave)

  // ---- opening, starting and discarding ---------------------------------------------

  /** Asks before the text of the email box is replaced although it could not be saved. */
  function confirmReplace(): Promise<boolean> {
    return askConfirm({
      title: __('Replace the text in the email box?'),
      message: __(
        'The text you are writing could not be saved as a draft. Continuing replaces it.',
      ),
      confirmLabel: __('Replace'),
      confirmIcon: 'lucide-replace',
    })
  }

  /** Saves what is in the email box as its own draft before it is replaced. False when the person said no. */
  async function keepCurrentText(): Promise<boolean> {
    if (!active.value) return true
    latest = options.getSnapshot()
    controller.update(latest)
    const result = await controller.save('Manual')
    if (result === 'failed' || result === 'conflict' || result === 'gone') {
      return confirmReplace()
    }
    return true
  }

  function tellAboutDroppedPieces(resumed: ResumedDraft) {
    if (resumed.droppedAttachments) {
      toast.warning(
        __(
          '{0} attachment(s) of the draft no longer exist and were left out.',
          [resumed.droppedAttachments],
        ),
      )
    }
    if (resumed.parentMissing) {
      toast.info(
        __(
          'The email this draft answered no longer exists. It is sent as a new email.',
        ),
      )
    }
    if (resumed.templateMissing) {
      toast.info(
        __(
          'The email template of this draft no longer exists and was left out.',
        ),
      )
    }
  }

  /** Put the draft `name` into the email box. Whatever was there is saved as a draft first. */
  async function resume(draftName: string): Promise<boolean> {
    if (!active.value) return false
    if (draftName === state.value.name) return true
    if (!(await keepCurrentText())) return false
    let draft
    try {
      draft = await getDraft(draftName)
    } catch (error) {
      toast.error(
        error instanceof DraftApiError && error.kind === 'permission'
          ? __('This draft is no longer available.')
          : __('The draft could not be opened. Try again in a moment.'),
      )
      void recordDrafts.reload()
      return false
    }
    const resumed = fromServerDraft(draft)
    missingAttachmentToldOnce = false
    // while the email box is rewritten its watchers must not save into the previous draft
    controller.suspend()
    await options.applySnapshot(resumed)
    controller.attach(draft.name, draft.modified, resumed.snapshot, true)
    controller.resume()
    latest = options.getSnapshot()
    writeLocal()
    tellAboutDroppedPieces(resumed)
    void recordDrafts.reload()
    return true
  }

  /** A new, empty email. The current text stays behind as its own draft. */
  async function startNew(): Promise<boolean> {
    if (!(await keepCurrentText())) return false
    controller.detach()
    await options.resetBlank()
    await nextTick()
    notifyChanged()
    void recordDrafts.reload()
    return true
  }

  /** Before the email box is rewritten by something that is not a draft (a reply to a timeline email): what is typed stays behind as its own draft. */
  async function keepBeforeReplace(): Promise<void> {
    if (!active.value) return
    // nothing saved on the server and nothing worth saving: nothing to keep apart
    if (!state.value.name && (!latest || snapshotIsEmpty(latest))) return
    await keepCurrentText()
    controller.detach()
  }

  /** Asks for the draft (if it has a copy on the server) and removes it. False when the person said no. */
  async function discard(): Promise<boolean> {
    // a first save may still be in flight: wait so the draft it creates is deleted too
    await controller.settle()
    const draftName = active.value ? state.value.name : null
    if (draftName && !(await confirmDiscard())) return false
    controller.detach()
    if (draftName) {
      try {
        await deleteDraft(draftName)
        recordDrafts.remove(draftName)
      } catch {
        toast.error(
          __(
            'The draft could not be deleted. It stays in your list of drafts.',
          ),
        )
        void recordDrafts.reload()
      }
    }
    return true
  }

  function confirmDiscard(): Promise<boolean> {
    return askConfirm({
      title: __('Discard this draft?'),
      message: __(
        'The saved draft is deleted and the text in the email box is cleared.',
      ),
      confirmLabel: __('Discard'),
      confirmIcon: 'lucide-trash-2',
      theme: 'red',
    })
  }

  // ---- conflict ------------------------------------------------------------------------

  /** "Load": the other version wins, this tab shows it. */
  async function loadServerVersion(): Promise<void> {
    const draftName = state.value.name
    if (!draftName) return
    try {
      const draft = await getDraft(draftName)
      const resumed = fromServerDraft(draft)
      controller.suspend()
      await options.applySnapshot(resumed)
      controller.attach(draft.name, draft.modified, resumed.snapshot, true)
      controller.resume()
      latest = options.getSnapshot()
      writeLocal()
      tellAboutDroppedPieces(resumed)
    } catch {
      toast.error(__('The draft could not be loaded. Try again in a moment.'))
    }
  }

  /** "Save as copy": this tab's text becomes a new draft; the other version stays as it is. */
  async function saveAsCopy(): Promise<void> {
    latest = options.getSnapshot()
    controller.update(latest)
    const result = await controller.saveAsCopy()
    if (result === 'failed') {
      toast.error(
        failureText(state.value.error?.kind, state.value.error?.reason),
      )
    }
    void recordDrafts.reload()
  }

  // ---- sending -------------------------------------------------------------------------

  let sendingName: string | null = null

  /** Call before the email is sent (or scheduled): from now on the box must not save, whatever it shows. */
  function beforeSend() {
    sending = true
    sendingName = active.value ? state.value.name : null
    controller.suspend()
  }

  /** The email was sent: now (and only now) the draft goes. A failing delete is a warning, never a silent retry. */
  async function afterSendSuccess(): Promise<void> {
    // a first save may still be in flight: wait for it so its draft name is known
    await controller.settle()
    const draftName = sendingName ?? (active.value ? state.value.name : null)
    sendingName = null
    controller.detach()
    sending = false
    controller.resume()
    writeLocal()
    if (!draftName) return
    try {
      await deleteDraft(draftName)
      recordDrafts.remove(draftName)
    } catch {
      toast.warning(
        __(
          'The email was sent, but its draft could not be deleted. Delete it from the list of drafts.',
        ),
      )
      void recordDrafts.reload()
    }
  }

  /** The send failed and the box keeps its text: the draft is live again. */
  async function afterSendFailure(): Promise<void> {
    sendingName = null
    await nextTick()
    sending = false
    controller.resume()
    notifyChanged()
  }

  // ---- what the email box shows ------------------------------------------------------------

  const indicator = computed<Indicator>(() => {
    const current = state.value
    switch (current.status) {
      case 'saving':
        return { kind: 'saving', label: __('Saving…'), tooltip: '' }
      case 'saved': {
        const at = current.savedAt
          ? formatUserTime(dayjs(current.savedAt))
          : current.modified
            ? formatUserTime(current.modified)
            : ''
        return {
          kind: 'saved',
          label: at ? __('Saved {0}', [at]) : __('Saved'),
          tooltip: __('The draft is saved on the server.'),
        }
      }
      case 'dirty':
        return {
          kind: 'unsaved',
          label: emailDraftAutosave.value ? '' : __('Not saved'),
          tooltip: emailDraftAutosave.value
            ? __('The latest changes are saved in a moment.')
            : __('Press Save draft to keep the latest changes.'),
        }
      case 'error':
        return {
          kind: 'error',
          label: __('Not saved'),
          tooltip:
            failureText(current.error?.kind, current.error?.reason) +
            ' ' +
            __('Your text is kept in this browser.'),
        }
      case 'conflict':
        return {
          kind: 'conflict',
          label: __('Changed elsewhere'),
          tooltip: __('This draft was saved from another tab or device.'),
        }
      case 'gone':
        return {
          kind: 'gone',
          label: __('Draft removed'),
          tooltip: __('This draft no longer exists on the server.'),
        }
      default:
        return { kind: 'idle', label: '', tooltip: '' }
    }
  })

  /** Drafts of the record other than the one in the box (the badge of the drafts button). */
  const otherDrafts = computed(
    () =>
      recordDrafts.items.filter((item) => item.name !== state.value.name)
        .length,
  )

  // A copy left by a time when drafts were on must not come back later (it could hold a text that was sent since).
  // Only when the server really said "off", never on a failed answer.
  watch(
    [emailDraftConfigLoaded, active],
    ([loaded, on]) => {
      if (loaded && !on) safeRemove(storageKey)
    },
    { immediate: true },
  )

  watch(active, async (on, was) => {
    if (on === was) return
    if (!on) return deactivate()
    const record = readLocal()
    if (record) await options.restoreLate(record)
    activate(record)
  })

  return {
    active,
    state,
    indicator,
    recordDrafts,
    otherDrafts,
    currentName: computed(() => state.value.name),
    readLocal,
    activate,
    notifyChanged,
    saveNow,
    flush,
    resume,
    startNew,
    keepBeforeReplace,
    discard,
    loadServerVersion,
    saveAsCopy,
    beforeSend,
    afterSendSuccess,
    afterSendFailure,
    dispose: () => controller.dispose(),
  }
}

// localStorage can be full, blocked or missing: the email box works without it

function safeGet(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

function safeSet(key: string, value: string) {
  try {
    localStorage.setItem(key, value)
  } catch (error) {
    console.warn('The local copy of the draft could not be written', error)
  }
}

function safeRemove(key: string) {
  try {
    localStorage.removeItem(key)
  } catch {
    // nothing to remove
  }
}
