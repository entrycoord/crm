<template>
  <div class="relative flex justify-between gap-3 border-t px-4 py-2.5">
    <div
      v-if="showEmailBox || showCommentBox"
      class="group absolute inset-x-0 -top-1 z-10 flex h-2 cursor-row-resize touch-none items-center"
      @pointerdown="startResize"
      @pointermove="resize"
      @pointerup="stopResize"
      @pointercancel="stopResize"
    >
      <div
        class="h-0.5 w-full bg-surface-gray-4 opacity-0 transition-opacity group-hover:opacity-100"
        :class="{ 'opacity-100': resizing }"
      />
    </div>
    <div class="flex gap-1.5">
      <Button
        variant="ghost"
        :class="[
          showEmailBox ? '!bg-surface-gray-4 hover:!bg-surface-gray-3' : '',
        ]"
        :label="__('Reply')"
        :iconLeft="Email2Icon"
        @click="toggleEmailBox()"
      >
        <template v-if="draftCount" #suffix>
          <Tooltip :text="__('Drafts of this record')">
            <span
              class="grid min-w-4 place-items-center rounded-full bg-surface-gray-7 px-1 text-[10px] leading-4 text-ink-white"
              data-testid="reply-drafts-badge"
            >
              {{ draftCount }}
            </span>
          </Tooltip>
        </template>
      </Button>
      <Button
        variant="ghost"
        :label="__('Comment')"
        :class="[
          showCommentBox ? '!bg-surface-gray-4 hover:!bg-surface-gray-3' : '',
        ]"
        :iconLeft="CommentIcon"
        @click="toggleCommentBox()"
      />
    </div>
  </div>
  <div
    v-show="showEmailBox"
    ref="emailPanel"
    @keydown.ctrl.enter.capture.stop="submitEmail"
    @keydown.meta.enter.capture.stop="submitEmail"
  >
    <EmailEditor
      ref="newEmailEditor"
      v-model:content="newEmail"
      v-model="doc"
      v-model:attachments="attachments"
      :submitButtonProps="{
        variant: 'solid',
        onClick: submitEmail,
        disabled: emailEmpty,
      }"
      :scheduleSend="scheduleEmail"
      :discardButtonProps="{ onClick: discardEmail }"
      :editable="showEmailBox"
      :height="clampedEditorHeight"
      :doctype="doctype"
      :subject="subject"
      :placeholder="
        __('Hi John, \n\nCan you please provide more details on this...')
      "
    />
  </div>
  <div
    v-show="showCommentBox"
    ref="commentPanel"
    @keydown.ctrl.enter.capture.stop="submitComment"
    @keydown.meta.enter.capture.stop="submitComment"
  >
    <CommentBox
      ref="newCommentEditor"
      v-model:content="newComment"
      v-model="doc"
      v-model:attachments="attachments"
      :submitButtonProps="{
        variant: 'solid',
        onClick: submitComment,
        disabled: commentEmpty,
      }"
      :discardButtonProps="{
        onClick: async () => {
          await deleteAttachedFiles()
          showCommentBox = false
          newComment = ''
        },
      }"
      :editable="showCommentBox"
      :height="clampedEditorHeight"
      :doctype="doctype"
      :placeholder="__('@John, can you please check this?')"
    />
  </div>
</template>

<script setup>
import EmailEditor from '@/components/EmailEditor.vue'
import CommentBox from '@/components/CommentBox.vue'
import CommentIcon from '@/components/Icons/CommentIcon.vue'
import Email2Icon from '@/components/Icons/Email2Icon.vue'
import { isContentEmpty } from '@/utils'
import { createDialog } from '@/utils/dialogs'
import {
  getEmailSubject,
  loadUserEmailSubjects,
} from '@/composables/emailSubject'
import { usersStore } from '@/stores/users'
import { useStorage, useWindowSize } from '@vueuse/core'
import { useTelemetry } from '@framework/ui/telemetry'
import { call, toast, Tooltip } from 'frappe-ui'
import { ref, watch, computed, nextTick, onBeforeUnmount, onMounted } from 'vue'
import { useRoute } from 'vue-router'
import { useRecordDrafts } from '@/email-drafts/useRecordDrafts'
import {
  emailDraftsEnabled,
  loadEmailDraftConfig,
} from '@/email-drafts/useEmailDraftConfig'
import { withoutSignature } from '@/utils/emailSignature'

const props = defineProps({
  doctype: { type: String, default: 'CRM Lead' },
})

const doc = defineModel({ type: Object, default: () => ({}) })
const reload = defineModel('reload', { type: Boolean })

const emit = defineEmits(['scroll'])

const { getUser } = usersStore()
const { capture } = useTelemetry()

const showEmailBox = ref(false)
const showCommentBox = ref(false)
const newEmail = useStorage(
  `emailBoxContent-${getUser().email}-${props.doctype}-${doc.value.name}`,
  '',
)
const newComment = useStorage(
  `commentBoxContent-${getUser().email}-${props.doctype}-${doc.value.name}`,
  '',
)
const newEmailEditor = ref(null)
const newCommentEditor = ref(null)

const MIN_EDITOR_HEIGHT = 112
const MAX_EDITOR_HEIGHT_RATIO = 0.6

const emailPanel = ref(null)
const commentPanel = ref(null)
const editorHeight = useStorage('communicationEditorHeight', 0)
const { height: windowHeight } = useWindowSize()
const resizing = ref(false)
let dragStart = null

const clampedEditorHeight = computed(
  () => editorHeight.value && clampEditorHeight(editorHeight.value),
)

function clampEditorHeight(height) {
  const max = windowHeight.value * MAX_EDITOR_HEIGHT_RATIO
  return Math.round(Math.min(Math.max(height, MIN_EDITOR_HEIGHT), max))
}

function startResize(event) {
  const panel = showEmailBox.value ? emailPanel.value : commentPanel.value
  const editor = panel?.querySelector('[data-resizable-editor]')
  if (!editor) return
  event.preventDefault()
  event.currentTarget.setPointerCapture(event.pointerId)
  dragStart = { y: event.clientY, height: editor.offsetHeight }
  resizing.value = true
}

function resize(event) {
  if (!dragStart) return
  editorHeight.value = clampEditorHeight(
    dragStart.height + dragStart.y - event.clientY,
  )
}

function stopResize() {
  dragStart = null
  resizing.value = false
}

const attachments = useStorage(
  `attachments-${getUser().email}-${props.doctype}-${doc.value.name}`,
  [],
  localStorage,
  {
    serializer: {
      read: (v) => (v ? JSON.parse(v) : []),
      write: (v) => JSON.stringify(v),
    },
  },
)

loadUserEmailSubjects()

const subject = computed(() => getEmailSubject(props.doctype, doc.value))

// A subject format that loads after mount needs no copying into the editor: its subject
// picker reads the `subject` prop live, and assigning it would turn it into typed text
watch(
  () => showEmailBox.value,
  (value) => {
    if (value) newEmailEditor.value.editor.commands.focus()
  },
)

watch(
  () => showCommentBox.value,
  (value) => {
    if (value) {
      newCommentEditor.value.editor.commands.focus()
    }
  },
)

const commentEmpty = computed(() => isContentEmpty(newComment.value))

const emailEmpty = computed(
  () =>
    isContentEmpty(newEmail.value) || !newEmailEditor.value?.toEmails?.length,
)

const emailBlocked = computed(
  () => emailEmpty.value || newEmailEditor.value?.sendBlocked,
)

async function sendMail(sendAfter = null) {
  let fromEmail = newEmailEditor.value.fromEmail || getUser().email
  let recipients = newEmailEditor.value.toEmails
  let subject = newEmailEditor.value.subject
  let inReplyTo = newEmailEditor.value.inReplyTo
  let cc = newEmailEditor.value.ccEmails || []
  let bcc = newEmailEditor.value.bccEmails || []

  if (attachments.value.length) {
    capture('email_attachments_added')
  }
  await call('frappe.core.doctype.communication.email.make', {
    recipients: recipients.join(', '),
    attachments: attachments.value.map((x) => x.name),
    cc: cc.join(', '),
    bcc: bcc.join(', '),
    subject: subject,
    content: newEmail.value,
    doctype: props.doctype,
    name: doc.value.name,
    send_email: 1,
    sender: fromEmail,
    sender_full_name: getUser()?.full_name || undefined,
    send_after: sendAfter || undefined,
    // the email this one answers, so mail clients keep it in the same conversation
    in_reply_to: inReplyTo || undefined,
    // the server adds the signature (once); the editor body never holds it
    signature_mode: newEmailEditor.value.signatureMode || 'default',
    email_template: newEmailEditor.value.emailTemplate || undefined,
  })
}

async function sendComment() {
  let _attachments = attachments.value.length
    ? attachments.value.map((x) => x.name)
    : []

  let comment = await call('crm.api.comment.add_comment', {
    reference_doctype: props.doctype,
    reference_name: doc.value.name,
    content: newComment.value,
    attachments: _attachments,
  })

  if (comment && attachments.value.length) {
    capture('comment_attachments_added')
  }
}

// `only`: the names of the files that may be deleted (the ones this session uploaded); the others stay on the record.
// Without it every attached file goes, as it always did.
async function deleteAttachedFiles(only = null) {
  if (!attachments.value || attachments.value.length === 0) return

  const deletePromises = attachments.value.map(async (file) => {
    if (only && !only.has(file.name)) return
    try {
      await call('frappe.client.delete', {
        doctype: 'File',
        name: file.name,
      })
    } catch (error) {
      console.warn(`Failed to delete file ${file.name}:`, error)
    }
  })

  await Promise.all(deletePromises)

  attachments.value = []
}

async function submitEmail() {
  if (emailBlocked.value) return
  // the box is about to be hidden and emptied: from now on it must not save, whatever it shows
  newEmailEditor.value?.drafts.beforeSend()
  showEmailBox.value = false
  // toast.promise returns the toast id (not the promise), so await the send
  // itself — otherwise the reload below fires before the email is committed and
  // the new email is missing from the refetched list.
  const sending = sendMail()
  toast.promise(sending, {
    loading: __('Sending email...'),
    success: __('Email sent'),
    error: (e) => e?.messages?.[0] || __('Failed to send email!'),
  })
  if (await afterSend(sending))
    capture('email_sent', { doctype: props.doctype })
}

function scheduleEmail(sendAfter, label, confirmed) {
  if (emailBlocked.value) return
  if (confirmed) return confirmSchedule(sendAfter, label)
  createDialog({
    title: __('Schedule email?'),
    message: __('It will be sent on {0}.', [label]),
    actions: [
      {
        label: __('Schedule'),
        variant: 'solid',
        onClick: ({ close }) => {
          close()
          confirmSchedule(sendAfter, label)
        },
      },
    ],
  })
}

async function confirmSchedule(sendAfter, label) {
  newEmailEditor.value?.drafts.beforeSend()
  showEmailBox.value = false
  const scheduling = sendMail(sendAfter)
  toast.promise(scheduling, {
    loading: __('Scheduling email...'),
    success: __('Email scheduled for {0}', [label]),
    error: (e) => e?.messages?.[0] || __('Failed to schedule email!'),
  })
  if (await afterSend(scheduling)) {
    capture('email_scheduled', { doctype: props.doctype })
  }
}

// Clears the draft and refreshes the timeline once the email is saved
async function afterSend(sending) {
  const drafts = newEmailEditor.value?.drafts
  try {
    await sending
  } catch {
    // the text is still in the box: its draft is live again
    drafts?.afterSendFailure()
    return false
  }
  newEmail.value = ''
  attachments.value = []
  newEmailEditor.value?.resetSubject()
  newEmailEditor.value?.resetSignature()
  // sent first, deleted after: a failing delete is a warning, the draft stays (no silent retry)
  drafts?.afterSendSuccess()
  reload.value = true
  emit('scroll')
  return true
}

async function submitComment() {
  if (commentEmpty.value) return
  showCommentBox.value = false
  const sending = sendComment()
  toast.promise(sending, {
    loading: __('Sending comment...'),
    success: __('Comment sent'),
    error: (e) => e?.messages?.[0] || __('Failed to send comment!'),
  })
  try {
    await sending
  } catch {
    return
  }
  newComment.value = ''
  attachments.value = []
  reload.value = true
  emit('scroll')
  capture('comment_sent', { doctype: props.doctype })
}

function toggleEmailBox() {
  if (showCommentBox.value) {
    showCommentBox.value = false
  }
  // hiding the box keeps the draft: save what was typed without waiting for the idle timer
  if (showEmailBox.value) newEmailEditor.value?.drafts.flush()
  showEmailBox.value = !showEmailBox.value
}

function toggleCommentBox() {
  if (showEmailBox.value) {
    showEmailBox.value = false
  }
  showCommentBox.value = !showCommentBox.value
}

// Callable from outside (e.g. the command palette); setting the exposed ref
// from a parent doesn't write through to .value, so open via a method.
function openCommentBox() {
  if (showEmailBox.value) {
    newEmailEditor.value?.drafts.flush()
    showEmailBox.value = false
  }
  showCommentBox.value = true
}

function openEmailBox() {
  if (showCommentBox.value) showCommentBox.value = false
  showEmailBox.value = true
}

// Discard removes the saved draft too (after asking) and the files this session uploaded for it; with drafts off it
// deletes every attached file, as it always did
async function discardEmail() {
  const editor = newEmailEditor.value
  if (!(await editor.drafts.discard())) return
  await deleteAttachedFiles(
    editor.drafts.active.value ? editor.uploadedHere : null,
  )
  showEmailBox.value = false
  editor.resetSubject()
  editor.resetSignature()
  editor.toEmails = doc.value.email ? [doc.value.email] : []
  editor.ccEmails = []
  editor.bccEmails = []
  editor.cc = false
  editor.bcc = false
  newEmail.value = ''
}

// Drafts of this record (and, on a deal, of its lead): the badge of the Reply button
const route = useRoute()
const recordDrafts = useRecordDrafts(props.doctype, String(doc.value.name))
const draftCount = computed(() =>
  emailDraftsEnabled.value ? recordDrafts.items.length : 0,
)
loadEmailDraftConfig().then(() => {
  if (emailDraftsEnabled.value) recordDrafts.reload()
})
watch(emailDraftsEnabled, (on) => on && recordDrafts.reload())

// "My drafts" opens a record with `?draft=<name>`: the box opens and the draft loads. The page may replace this
// component while it settles (a tab change), so the link is only taken off the address once a component that is
// still there has opened the draft.
let leaving = false
onBeforeUnmount(() => (leaving = true))
async function openDraftFromLink() {
  const name = route.query.draft
  if (!name) return
  await loadEmailDraftConfig()
  if (leaving) return
  if (emailDraftsEnabled.value) {
    openEmailBox()
    await nextTick()
    if (leaving) return
    await newEmailEditor.value?.drafts.resume(String(name))
    if (leaving) return
  }
  // off the address without a navigation: a route change would rebuild the whole record page (and this box)
  const address = new URL(window.location.href)
  address.searchParams.delete('draft')
  window.history.replaceState(window.history.state, '', address)
}
onMounted(openDraftFromLink)
watch(() => route.query.draft, openDraftFromLink)

const hasDraft = computed(
  () => !!attachments.value.length || !isContentEmpty(newEmail.value),
)

// Puts a cancelled scheduled email back in the composer
function restoreDraft(draft) {
  const split = (emails) =>
    emails
      ? emails
          .split(',')
          .map((e) => e.trim())
          .filter(Boolean)
      : []
  const editor = newEmailEditor.value
  editor.restoreSubject({
    subject: draft.subject,
    inReplyTo: draft.in_reply_to,
  })
  editor.toEmails = split(draft.recipients)
  editor.ccEmails = split(draft.cc)
  editor.bccEmails = split(draft.bcc)
  editor.cc = !!editor.ccEmails.length
  editor.bcc = !!editor.bccEmails.length
  editor.replyAddresses = [draft.sender?.match(/<(.+)>/)?.[1] || draft.sender]
  attachments.value = draft.attachments
  newEmail.value = withoutSignature(draft.content)
  openEmailBox()
}

defineExpose({
  show: showEmailBox,
  showComment: showCommentBox,
  editor: newEmailEditor,
  openCommentBox,
  openEmailBox,
  hasDraft,
  restoreDraft,
})
</script>
