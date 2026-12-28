<template>
  <Editor
    ref="textEditor"
    v-model="content"
    :extensions="extensions"
    :placeholder="placeholder"
    :editable="editable"
    :upload-function="
      (file) => uploadEmailImage(file, doctype, modelValue.name)
    "
  >
    <div class="relative w-full" @keydown.capture="onDraftKeydown">
      <div class="flex flex-col gap-3">
        <!-- Draft notices: a conflict, a failing save, the other drafts of the record -->
        <EmailDraftBar
          :drafts="drafts"
          :composer-empty="isContentEmpty(content)"
          @open-list="showDraftsModal = true"
        />
        <div
          v-if="from.length"
          class="mx-4 flex items-center gap-2 border-t pt-2.5 h-10"
        >
          <span class="text-xs text-ink-gray-4">{{ __('FROM') }}:</span>
          <FormControl
            v-model="fromEmail"
            type="select"
            variant="ghost"
            class="w-full"
            :placeholder="__('')"
            :options="from"
          />
        </div>
        <div
          class="mx-4 flex flex-wrap items-center gap-2"
          data-testid="composer-recipients"
          :class="from.length ? '' : 'border-t pt-2.5'"
        >
          <span class="text-xs text-ink-gray-4 mr-2">{{ __('TO') }}:</span>
          <EmailMultiSelect
            v-model="toEmails"
            class="min-w-40 flex-1"
            variant="ghost"
            :validate="validateEmail"
            :fetchContacts="true"
            :error-message="
              (value) => __('{0} is an invalid email address', [value])
            "
          />
          <div class="flex shrink-0 gap-1.5">
            <Button
              iconLeft="lucide-copy"
              :label="__('CC')"
              variant="ghost"
              :class="[
                cc
                  ? '!bg-surface-gray-4 hover:bg-surface-gray-3'
                  : '!text-ink-gray-4',
              ]"
              @click="toggleCC()"
            />
            <Button
              iconLeft="lucide-eye-off"
              :label="__('BCC')"
              variant="ghost"
              :class="[
                bcc
                  ? '!bg-surface-gray-4 hover:bg-surface-gray-3'
                  : '!text-ink-gray-4',
              ]"
              @click="toggleBCC()"
            />
          </div>
        </div>
        <div v-if="cc" class="mx-4 flex min-w-0 items-center gap-2">
          <span class="text-xs text-ink-gray-4">{{ __('CC') }}:</span>
          <EmailMultiSelect
            ref="ccInput"
            v-model="ccEmails"
            class="min-w-0 flex-1"
            variant="ghost"
            :fetchContacts="true"
            :validate="validateEmail"
            :error-message="
              (value) => __('{0} is an invalid email address', [value])
            "
          />
        </div>
        <div v-if="bcc" class="mx-4 flex min-w-0 items-center gap-2">
          <span class="text-xs text-ink-gray-4">{{ __('BCC') }}:</span>
          <EmailMultiSelect
            ref="bccInput"
            v-model="bccEmails"
            class="min-w-0 flex-1"
            variant="ghost"
            :fetchContacts="true"
            :validate="validateEmail"
            :error-message="
              (value) => __('{0} is an invalid email address', [value])
            "
          />
        </div>
        <div class="mx-4 flex flex-wrap items-center gap-x-2 gap-y-1 pb-2.5">
          <span class="text-xs text-ink-gray-4">{{ __('SUBJECT') }}:</span>
          <FormControl
            v-model="subjectSelection"
            type="select"
            variant="ghost"
            class="min-w-0 flex-1"
            :class="{ 'max-w-[40%]': isCustomSubject }"
            :options="subjectOptions"
            :aria-label="__('Subject')"
          />
          <input
            v-if="isCustomSubject"
            v-model="customSubject"
            :aria-label="__('Custom subject')"
            class="min-w-0 flex-1 border-none text-ink-gray-9 text-base bg-surface-base hover:bg-surface-base focus:border-none focus:!shadow-none focus-visible:!ring-0"
          />
          <Checkbox
            v-if="isCustomSubject && thread"
            v-model="newThread"
            :label="__('New thread')"
          />
        </div>
      </div>
      <EditorContent
        data-resizable-editor
        :class="[
          'prose-sm max-w-none [&_p.reply-to-content]:hidden',
          editable && 'mx-4 overflow-y-auto border-t py-3',
          // at least a few lines to write in, even when the signature preview and the toolbars take room
          editable && !height && 'min-h-32 max-h-[35vh]',
        ]"
        :style="editable && height ? { height: `${height}px` } : null"
      />
      <EditorTableMenu />
      <div v-if="editable" class="flex flex-col gap-2">
        <div
          v-if="signature && signature.show_preview !== false"
          class="mx-4 flex flex-col gap-1.5 border-t pt-2"
          data-signature-preview
        >
          <div class="flex flex-wrap items-center justify-between gap-2">
            <span class="text-xs text-ink-gray-5">
              {{ signature.label }}
            </span>
            <FormControl
              v-model="signatureMode"
              type="select"
              variant="ghost"
              size="sm"
              class="w-36"
              :aria-label="__('Signature')"
              :options="signatureModeOptions"
            />
          </div>
          <p v-if="signature.warning" class="text-xs text-ink-amber-5">
            {{ signature.warning }}
          </p>
          <!-- sanitized by the server -->
          <div
            v-if="signature.html"
            class="prose-sm max-h-20 max-w-none overflow-y-auto text-ink-gray-6"
            v-html="signature.html"
          />
        </div>
        <div
          v-if="unsubscribedEmails.length"
          role="status"
          class="mx-4 flex items-center gap-2 rounded-6 bg-surface-gray-2 px-3 py-2 text-sm text-ink-gray-7"
        >
          <span
            class="lucide-info size-4 shrink-0 text-ink-amber-5"
            aria-hidden="true"
          />
          {{
            __(
              "{0} unsubscribed from emails for this record, so they won't receive this email.",
              [unsubscribedEmails.join(', ')],
            )
          }}
        </div>
        <div class="flex flex-wrap gap-2 px-4">
          <AttachmentItem
            v-for="a in attachments"
            :key="a.file_url"
            :label="a.file_name"
          >
            <template #suffix>
              <span
                class="lucide-x h-3.5"
                aria-hidden="true"
                @click.stop="removeAttachment(a)"
              />
            </template>
          </AttachmentItem>
        </div>
        <div class="flex flex-wrap justify-between gap-2 border-t px-4 py-2.5">
          <div
            class="flex min-w-0 flex-1 basis-64 flex-wrap items-center gap-1"
            data-testid="composer-toolbar"
          >
            <Button
              :tooltip="__('Insert Email Template')"
              variant="ghost"
              :icon="EmailTemplateIcon"
              @click="showEmailTemplateSelectorModal = true"
            />
            <Tooltip v-if="drafts.active.value" :text="__('Drafts')">
              <span class="relative inline-flex">
                <Button
                  variant="ghost"
                  :icon="LucideFilePenLine"
                  :aria-label="__('Drafts')"
                  data-testid="email-drafts-button"
                  @click="showDraftsModal = true"
                />
                <span
                  v-if="drafts.otherDrafts.value"
                  class="pointer-events-none absolute end-0 top-0 grid min-w-3.5 place-items-center rounded-full bg-surface-gray-7 px-1 text-[10px] leading-3.5 text-ink-white"
                  data-testid="email-drafts-badge"
                >
                  {{ drafts.otherDrafts.value }}
                </span>
              </span>
            </Tooltip>
            <FileUploader
              :doctype="doctype"
              :docname="modelValue.name"
              private
              @success="onUploaded"
            >
              <template #default="{ openFileSelector }">
                <Button
                  :tooltip="__('Attach a File')"
                  :icon="AttachmentIcon"
                  variant="ghost"
                  @click="openFileSelector()"
                />
              </template>
            </FileUploader>
            <EditorFixedMenu :items="fullToolbar" class="min-w-0 flex-wrap" />
            <IconPicker
              v-model="emoji"
              @update:modelValue="() => appendEmoji()"
            >
              <Button
                :tooltip="__('Insert Emoji')"
                :icon="SmileIcon"
                variant="ghost"
              />
            </IconPicker>
          </div>
          <div class="flex shrink-0 items-center justify-end space-x-2">
            <slot name="actions" />
            <EmailDraftStatus
              v-if="drafts.active.value"
              :indicator="drafts.indicator.value"
            />
            <Tooltip
              v-if="drafts.active.value"
              :text="
                isMac ? __('Save draft (⌘ + S)') : __('Save draft (Ctrl + S)')
              "
            >
              <Button
                icon="lucide-save"
                :aria-label="__('Save draft')"
                data-testid="email-draft-save"
                :loading="drafts.state.value.status === 'saving'"
                @click="drafts.saveNow()"
              />
            </Tooltip>
            <Button
              iconLeft="lucide-x"
              v-bind="discardButtonProps || {}"
              :label="__('Discard')"
            />
            <div class="flex">
              <Button
                iconLeft="lucide-send"
                variant="solid"
                v-bind="submitButtonProps || {}"
                :class="{ 'rounded-r-none': scheduleSend }"
                :disabled="submitButtonProps?.disabled || sendBlocked"
                :label="
                  isMobileView
                    ? __('Send')
                    : `${__('Send')} (${submitShortcutLabel})`
                "
              />
              <ScheduleSendButton
                v-if="scheduleSend"
                :disabled="submitButtonProps?.disabled || sendBlocked"
                @schedule="scheduleSend"
              />
            </div>
          </div>
        </div>
      </div>
    </div>
  </Editor>
  <EmailTemplateSelectorModal
    v-model="showEmailTemplateSelectorModal"
    :doctype="doctype"
    @apply="applyEmailTemplate"
  />
  <EmailDraftsModal
    v-if="drafts.active.value"
    v-model="showDraftsModal"
    :drafts="drafts"
  />
</template>

<script setup>
import IconPicker from '@/components/IconPicker.vue'
import ScheduleSendButton from '@/components/ScheduleSendButton.vue'
import SmileIcon from '@/components/Icons/SmileIcon.vue'
import EmailTemplateIcon from '@/components/Icons/EmailTemplateIcon.vue'
import AttachmentIcon from '@/components/Icons/AttachmentIcon.vue'
import AttachmentItem from '@/components/AttachmentItem.vue'
import EmailMultiSelect from '@/components/Controls/EmailMultiSelect.vue'
import EmailTemplateSelectorModal from '@/components/Modals/EmailTemplateSelectorModal.vue'
import {
  buildEditorExtensions,
  fullToolbar,
  uploadEmailImage,
} from '@/components/editor/config'
import EmailDraftBar from '@/email-drafts/EmailDraftBar.vue'
import EmailDraftStatus from '@/email-drafts/EmailDraftStatus.vue'
import EmailDraftsModal from '@/email-drafts/EmailDraftsModal.vue'
import { emptySnapshot } from '@/email-drafts/emailDraftCore'
import { useEmailDraft } from '@/email-drafts/useEmailDraft'
import { loadEmailDraftConfig } from '@/email-drafts/useEmailDraftConfig'
import {
  Checkbox,
  FileUploader,
  Tooltip,
  call,
  FormControl,
  toast,
} from 'frappe-ui'
import {
  Editor,
  EditorContent,
  EditorFixedMenu,
  EditorTableMenu,
} from 'frappe-ui/editor'
import { useTelemetry } from '@framework/ui/telemetry'
import { useDocument } from '@/data/document'
import { isMobileView } from '@/composables/settings'
import {
  validateEmail,
  submitShortcutLabel,
  isContentEmpty,
  isMac,
} from '@/utils'
import {
  SUBJECT_CHOICE,
  continuesThread,
  resolveSubjectChoice,
  stripReplyPrefix,
  subjectChoices,
  subjectOf,
} from '@/utils/emailThreading'
import Paragraph from '@tiptap/extension-paragraph'
import { ref, computed, nextTick, inject, onBeforeUnmount, watch } from 'vue'
import LucideFilePenLine from '~icons/lucide/file-pen-line'

const props = defineProps({
  placeholder: { type: String, default: null },
  editable: { type: Boolean, default: true },
  doctype: { type: String, default: 'CRM Lead' },
  subject: { type: String, default: __('Email From Lead') },
  editorProps: { type: Object, default: () => ({}) },
  submitButtonProps: { type: Object, default: () => ({}) },
  discardButtonProps: { type: Object, default: () => ({}) },
  // (sendAfter, label, confirmed) => void; shows the schedule-send menu next to Send
  scheduleSend: { type: Function, default: null },
  height: { type: Number, default: 0 },
})

const CustomParagraph = Paragraph.extend({
  addAttributes() {
    return {
      class: {
        default: null,
        renderHTML: (attributes) => {
          if (!attributes.class) {
            return {}
          }
          return {
            class: `${attributes.class}`,
          }
        },
      },
    }
  },
})

const modelValue = defineModel({ type: Object })
const attachments = defineModel('attachments', {
  type: Array,
  default: () => [],
})
const content = defineModel('content', { type: String, default: '' })

const { capture } = useTelemetry()
const { user: sessionUser } = inject('session')
const { document: user } = useDocument('User', sessionUser)

const textEditor = ref(null)
const cc = ref(false)
const bcc = ref(false)
const emoji = ref('')

// Subject and thread. `thread` is the email a message answers (newest email of the record, or the
// one picked with Reply); the subject choice decides whether the message continues it.
const thread = ref(null)
const threadPinned = ref(false)
const pickedSubject = ref(null)
const customSubject = ref('')
const newThread = ref(false)
const templateSubject = ref('')

const subjectContext = computed(() => ({
  thread: thread.value,
  templateSubject: templateSubject.value,
  defaultSubject: props.subject,
  customSubject: customSubject.value,
  newThread: newThread.value,
}))
const subjectChoice = computed(() =>
  resolveSubjectChoice(pickedSubject.value, subjectContext.value),
)
const isCustomSubject = computed(
  () => subjectChoice.value === SUBJECT_CHOICE.CUSTOM,
)
// Assigning a subject from outside (a restored draft, ...) means free text
const messageSubject = computed({
  get: () => subjectOf(subjectChoice.value, subjectContext.value),
  set: (value) => {
    customSubject.value = value
    pickedSubject.value = SUBJECT_CHOICE.CUSTOM
  },
})
const subjectOptions = computed(() => [
  ...subjectChoices(subjectContext.value).map((c) => ({
    label: c.subject,
    value: c.value,
  })),
  { label: __('Custom...'), value: SUBJECT_CHOICE.CUSTOM },
])
const subjectSelection = computed({
  get: () => subjectChoice.value,
  set: (value) => {
    if (value === SUBJECT_CHOICE.CUSTOM && !customSubject.value)
      customSubject.value = messageSubject.value
    pickedSubject.value = value
  },
})
// Name of the email this message answers; empty starts a new thread
const inReplyTo = computed(() =>
  continuesThread(subjectChoice.value, subjectContext.value)
    ? thread.value.name
    : null,
)

async function loadThread() {
  const name = modelValue.value?.name
  if (threadPinned.value || !name) return
  try {
    const target = await call('crm.api.email.get_thread_target', {
      doctype: props.doctype,
      name,
    })
    if (!threadPinned.value) thread.value = target || null
  } catch (error) {
    // Without a thread the mail still goes out, as a new conversation
    console.warn('Could not look up the email thread', error)
    if (!threadPinned.value) thread.value = null
  }
}

// Reply / Reply All on a timeline email: that email is the one answered
function startReply(email) {
  thread.value = { name: email.name, subject: email.subject }
  threadPinned.value = true
  pickedSubject.value = null
  customSubject.value = ''
  newThread.value = false
}

// A scheduled email taken back to the composer keeps its subject and thread
function restoreSubject({ subject: restored, inReplyTo: answered }) {
  customSubject.value = restored || ''
  pickedSubject.value = SUBJECT_CHOICE.CUSTOM
  if (answered) {
    thread.value = { name: answered, subject: stripReplyPrefix(restored) }
    threadPinned.value = true
    newThread.value = false
  } else {
    newThread.value = true
  }
}

// After sending or discarding: forget the picked subject and thread, look the thread up again
function resetSubject() {
  threadPinned.value = false
  pickedSubject.value = null
  customSubject.value = ''
  newThread.value = false
  templateSubject.value = ''
  loadThread()
}

watch(() => [modelValue.value?.name, props.editable], loadThread, {
  immediate: true,
})
const fromEmail = ref('')
const toEmails = ref(modelValue.value.email ? [modelValue.value.email] : [])
const ccEmails = ref([])
const bccEmails = ref([])
const ccInput = ref(null)
const bccInput = ref(null)

const extensions = buildEditorExtensions({
  starterKit: { paragraph: false },
  extra: [CustomParagraph],
})

const from = computed(() => {
  if (!user.doc || !user.doc.user_emails?.length) return []
  // accounts without outgoing can't send; the backend would fall back to the default account
  let emails = user.doc.user_emails
    .filter((e) => e.enable_outgoing)
    .map((e) => {
      return {
        label: e.email_account + ' <' + e.email_id + '>',
        value: e.email_id,
      }
    })

  if (emails.length == 1 && emails[0].email_id === sessionUser) return []

  return emails
})

const replyAddresses = ref([])

// The user's own addresses: reply leaves them out of the recipients. The site's mailboxes are filtered by the
// server (crm.api.email.get_reply_all_recipients), their list is not sent to the browser.
const ownAddresses = computed(() => [
  sessionUser,
  ...(user.doc?.user_emails || []).map((e) => e.email_id),
])

watch(
  [from, replyAddresses],
  ([fromOptions, addresses]) => {
    let match = addresses.find((a) => fromOptions.some((f) => f.value === a))
    if (match) {
      fromEmail.value = match
      replyAddresses.value = []
    } else if (!fromOptions.find((f) => f.value === fromEmail.value)) {
      fromEmail.value = fromOptions.length ? fromOptions[0].value : ''
    }
  },
  { immediate: true },
)

const editor = computed(() => textEditor.value?.editor)

// Signature. The editor never holds it: the server adds it once when the email is saved. The preview
// says which one that will be; the selector overrides the server's rule for this email.
const signatureMode = ref('default')
const emailTemplate = ref('')
const signature = ref(null)
const signatureModeOptions = [
  { label: __('Default'), value: 'default' },
  { label: __('Own'), value: 'user' },
  { label: __('Email Account'), value: 'account' },
  { label: __('None'), value: 'none' },
]

async function loadSignature(sender, mode, template, name, canEdit) {
  if (!canEdit || !name) return
  try {
    const result = await call('crm.api.signature.get_signature_preview', {
      reference_doctype: props.doctype,
      reference_name: name,
      email_template: template || undefined,
      mode,
      sender: sender || undefined,
    })
    if (isCurrentSignatureRequest(sender, mode, template, name))
      signature.value = result
  } catch (error) {
    // Without a preview the email still goes out, signed by the server
    console.warn('Could not load the email signature preview', error)
    signature.value = null
  }
}

const isCurrentSignatureRequest = (sender, mode, template, name) =>
  sender === (fromEmail.value || sessionUser) &&
  mode === signatureMode.value &&
  template === emailTemplate.value &&
  name === modelValue.value?.name

watch(
  [
    () => fromEmail.value || sessionUser,
    signatureMode,
    emailTemplate,
    () => modelValue.value?.name,
    () => props.editable,
  ],
  (args) => loadSignature(...args),
  { immediate: true },
)

function resetSignature() {
  signatureMode.value = 'default'
  emailTemplate.value = ''
}

const unsubscribedEmails = ref([])
const checkingRecipients = ref(false)
const sendBlocked = computed(
  () => checkingRecipients.value || !!unsubscribedEmails.value.length,
)

const allRecipients = computed(() => [
  ...new Set([...toEmails.value, ...ccEmails.value, ...bccEmails.value]),
])

watch(
  [allRecipients, () => modelValue.value.name],
  async ([emails, name], _, onCleanup) => {
    let stale = false
    onCleanup(() => (stale = true))
    if (!emails.length || !name) {
      unsubscribedEmails.value = []
      checkingRecipients.value = false
      return
    }
    checkingRecipients.value = true
    // Fail open: frappe drops unsubscribed recipients on its own, so a failed
    // check should not stop every email from being sent.
    const unsubscribed = await call('crm.api.get_unsubscribed_emails', {
      emails,
      doctype: props.doctype,
      name,
    }).catch(() => [])
    if (stale) return
    unsubscribedEmails.value = unsubscribed
    checkingRecipients.value = false
  },
  { immediate: true },
)

watch(unsubscribedEmails, (emails) => {
  if (emails.some((e) => ccEmails.value.includes(e))) cc.value = true
  if (emails.some((e) => bccEmails.value.includes(e))) bcc.value = true
})

function removeAttachment(attachment) {
  attachments.value = attachments.value.filter((a) => a !== attachment)
}

const showEmailTemplateSelectorModal = ref(false)

async function applyEmailTemplate(template) {
  let doc = modelValue.value

  let data = await call(
    'frappe.email.doctype.email_template.email_template.get_email_template',
    {
      template_name: template.name,
      // fields are the template context, so nesting doc lets {{ doc.field }} work too
      doc: { ...doc, doc },
    },
  )

  // The subject picker offers it; it no longer replaces the subject on its own
  templateSubject.value = data.subject || ''
  emailTemplate.value = template.name

  if (data.message) {
    content.value = data.message
  }
  showEmailTemplateSelectorModal.value = false
  capture('email_template_applied', { doctype: props.doctype })
}

function appendEmoji() {
  editor.value.commands.insertContent(emoji.value)
  editor.value.commands.focus()
  emoji.value = ''
  capture('emoji_inserted_in_email', { emoji: emoji.value })
}

// Callable from outside (e.g. the command palette); setting the exposed ref
// from a parent doesn't write through to .value, so open via a method.
function openTemplateSelector() {
  showEmailTemplateSelectorModal.value = true
}

function toggleCC() {
  cc.value = !cc.value
  if (cc.value) nextTick(() => ccInput.value.setFocus())
}

function toggleBCC() {
  bcc.value = !bcc.value
  if (bcc.value) nextTick(() => bccInput.value.setFocus())
}

// ─── Email drafts ─────────────────────────────────────────────
// Off unless the settings switch them on (Settings > Email > Drafts); then the box saves itself on the server and
// keeps a copy in this browser. Off, it behaves as it always did.
const showDraftsModal = ref(false)
// Files the paperclip uploaded in this session: the only ones Discard deletes
const uploadedHere = new Set()
loadEmailDraftConfig()

function onUploaded(file) {
  attachments.value.push(file)
  uploadedHere.add(file.name)
}

// How the subject is kept in a draft: the answered email decides between "thread" and "new thread"; the picked text
// only needs saving when it is not the one the picker offers by itself
function draftSubjectMode() {
  const choice = subjectChoice.value
  if (choice === SUBJECT_CHOICE.DEFAULT) return 'default'
  if (choice === SUBJECT_CHOICE.REPLY) return 'thread'
  return inReplyTo.value ? 'custom' : 'new_thread'
}

function currentSnapshot() {
  return {
    content: content.value || '',
    to: [...toEmails.value],
    cc: [...ccEmails.value],
    bcc: [...bccEmails.value],
    sender: fromEmail.value || '',
    signatureMode: signatureMode.value,
    attachments: attachments.value.map((file) => ({
      name: file.name,
      file_name: file.file_name,
      file_url: file.file_url,
      is_private: file.is_private,
    })),
    subject: messageSubject.value,
    subjectMode: draftSubjectMode(),
    inReplyTo: inReplyTo.value || '',
    emailTemplate: emailTemplate.value || '',
  }
}

// The sender a draft wants; it is taken when it is still one of the user's outgoing accounts, else the default stays
// and the person is told
const pendingSender = ref('')
watch(
  [from, pendingSender, () => user.doc],
  () => {
    const wanted = pendingSender.value
    if (!wanted || !user.doc) return
    pendingSender.value = ''
    if (from.value.some((f) => f.value === wanted)) {
      fromEmail.value = wanted
    } else if (from.value.length) {
      toast.warning(
        __(
          'The sender address of this draft is no longer available; the default is used.',
        ),
      )
    }
  },
  { immediate: true },
)

// The subject and thread of a draft; a missing thread is a new thread (the server said so with a warning)
function applyDraftSubject(snapshot) {
  if (snapshot.subjectMode === 'default') return resetSubject()
  if (snapshot.subjectMode === 'thread' && snapshot.inReplyTo) {
    thread.value = {
      name: snapshot.inReplyTo,
      subject: stripReplyPrefix(snapshot.subject),
    }
    threadPinned.value = true
    pickedSubject.value = null
    customSubject.value = ''
    newThread.value = false
    templateSubject.value = ''
    return
  }
  restoreSubject({
    subject: snapshot.subject,
    inReplyTo: snapshot.subjectMode === 'new_thread' ? '' : snapshot.inReplyTo,
  })
}

// Everything but the text, from a local copy or a draft. Recipients stay as they are when the draft has none.
function applySnapshotParts(snapshot) {
  if (snapshot.to.length || snapshot.cc.length || snapshot.bcc.length) {
    toEmails.value = [...snapshot.to]
    ccEmails.value = [...snapshot.cc]
    bccEmails.value = [...snapshot.bcc]
    cc.value = ccEmails.value.length > 0
    bcc.value = bccEmails.value.length > 0
  }
  // the sender can only be checked once the user's email accounts are loaded
  if (snapshot.sender) pendingSender.value = snapshot.sender
  signatureMode.value = snapshot.signatureMode
  emailTemplate.value = snapshot.emailTemplate || ''
  attachments.value = snapshot.attachments.map((file) => ({ ...file }))
  applyDraftSubject(snapshot)
}

async function applySnapshot({ snapshot }) {
  content.value = snapshot.content
  toEmails.value = modelValue.value.email ? [modelValue.value.email] : []
  ccEmails.value = []
  bccEmails.value = []
  cc.value = false
  bcc.value = false
  applySnapshotParts(snapshot)
  await nextTick()
  editor.value?.commands.focus('start')
}

async function resetBlank() {
  const blank = emptySnapshot()
  content.value = ''
  toEmails.value = modelValue.value.email ? [modelValue.value.email] : []
  ccEmails.value = [...blank.cc]
  bccEmails.value = [...blank.bcc]
  cc.value = false
  bcc.value = false
  attachments.value = []
  resetSignature()
  resetSubject()
  editor.value?.commands.focus('start')
}

// The setting was switched on after this box opened: bring back the rest of the local copy, if the text is as it was
function restoreLate(record) {
  if ((content.value || '') === record.snapshot.content) {
    applySnapshotParts(record.snapshot)
  }
}

const drafts = useEmailDraft({
  doctype: props.doctype,
  name: String(modelValue.value?.name),
  getSnapshot: currentSnapshot,
  applySnapshot,
  resetBlank,
  restoreLate,
})

// The browser's copy of the whole box (recipients, subject, ...), user-scoped. The text itself also lives in the
// storage of CommunicationArea, which works with drafts off.
const localCopy = drafts.active.value ? drafts.readLocal() : null
if (localCopy) {
  if ((content.value || '') === localCopy.snapshot.content) {
    applySnapshotParts(localCopy.snapshot)
  }
}
if (drafts.active.value) drafts.activate(localCopy)

function onDraftKeydown(event) {
  if (
    (event.metaKey || event.ctrlKey) &&
    event.key.toLowerCase() === 's' &&
    drafts.active.value
  ) {
    event.preventDefault()
    drafts.saveNow()
  }
}

// Every change of what a draft keeps: the local copy now, the server soon
watch(
  [
    content,
    toEmails,
    ccEmails,
    bccEmails,
    signatureMode,
    emailTemplate,
    attachments,
    fromEmail,
    messageSubject,
    inReplyTo,
  ],
  () => drafts.notifyChanged(),
  { deep: true },
)

onBeforeUnmount(() => {
  // the record is being left (or the tab switched): one last save, then the engine stops
  drafts.flush().finally(() => drafts.dispose())
})

defineExpose({
  drafts,
  uploadedHere,
  editor,
  showEmailTemplateSelectorModal,
  openTemplateSelector,
  subject: messageSubject,
  inReplyTo,
  startReply,
  restoreSubject,
  resetSubject,
  resetSignature,
  signatureMode,
  emailTemplate,
  ownAddresses,
  cc,
  bcc,
  fromEmail,
  replyAddresses,
  toEmails,
  ccEmails,
  bccEmails,
  sendBlocked,
})
</script>
