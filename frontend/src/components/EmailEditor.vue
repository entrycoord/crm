<template>
  <Editor
    ref="textEditor"
    v-model="content"
    :extensions="extensions"
    :placeholder="placeholder"
    :editable="editable"
    :upload-function="(file) => uploadFile(file, doctype, modelValue.name)"
  >
    <div class="relative w-full">
      <div class="flex flex-col gap-3">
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
          class="mx-4 flex items-center gap-2 max-sm:flex-wrap"
          :class="from.length ? '' : 'border-t pt-2.5'"
        >
          <span class="text-xs text-ink-gray-4 mr-2">{{ __('TO') }}:</span>
          <EmailMultiSelect
            v-model="toEmails"
            class="min-w-0 flex-1 max-sm:min-w-[10rem]"
            variant="ghost"
            :validate="validateEmail"
            :fetchContacts="true"
            :error-message="
              (value) => __('{0} is an invalid email address', [value])
            "
          />
          <div class="flex shrink-0 gap-1.5 max-sm:ml-auto">
            <Button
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
        <div v-if="cc" class="mx-4 flex items-center gap-2">
          <span class="text-xs text-ink-gray-4">{{ __('CC') }}:</span>
          <EmailMultiSelect
            ref="ccInput"
            v-model="ccEmails"
            class="flex-1"
            variant="ghost"
            :fetchContacts="true"
            :validate="validateEmail"
            :error-message="
              (value) => __('{0} is an invalid email address', [value])
            "
          />
        </div>
        <div v-if="bcc" class="mx-4 flex items-center gap-2">
          <span class="text-xs text-ink-gray-4">{{ __('BCC') }}:</span>
          <EmailMultiSelect
            ref="bccInput"
            v-model="bccEmails"
            class="flex-1"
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
          editable && !height && 'max-h-[35vh]',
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
            class="prose-sm max-h-32 max-w-none overflow-y-auto text-ink-gray-6"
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
        <div
          class="flex justify-between gap-2 overflow-hidden border-t px-4 py-2.5 max-sm:flex-col"
        >
          <div class="flex min-w-0 items-center gap-1 overflow-x-auto">
            <Button
              :tooltip="__('Insert Email Template')"
              variant="ghost"
              :icon="EmailTemplateIcon"
              @click="showEmailTemplateSelectorModal = true"
            />
            <FileUploader
              :doctype="doctype"
              :docname="modelValue.name"
              private
              @success="(f) => attachments.push(f)"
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
            <EditorFixedMenu :items="fullToolbar" />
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
            <Button v-bind="discardButtonProps || {}" :label="__('Discard')" />
            <div class="flex">
              <Button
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
  uploadFile,
} from '@/components/editor/config'
import { Checkbox, FileUploader, call, FormControl } from 'frappe-ui'
import {
  Editor,
  EditorContent,
  EditorFixedMenu,
  EditorTableMenu,
} from 'frappe-ui/editor'
import { useTelemetry } from '@framework/ui/telemetry'
import { useDocument } from '@/data/document'
import { isMobileView } from '@/composables/settings'
import { validateEmail, submitShortcutLabel } from '@/utils'
import {
  SUBJECT_CHOICE,
  continuesThread,
  resolveSubjectChoice,
  stripReplyPrefix,
  subjectChoices,
  subjectOf,
} from '@/utils/emailThreading'
import Paragraph from '@tiptap/extension-paragraph'
import { ref, computed, nextTick, inject, watch } from 'vue'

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
const subject = computed({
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
      customSubject.value = subject.value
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

// Addresses of every Email Account of the site (shared mailboxes too): mail to one of them would come back
// as a new incoming email
const accountAddresses = ref([])
async function loadAccountAddresses() {
  try {
    accountAddresses.value =
      (await call('crm.api.email.get_own_email_addresses')) || []
  } catch (error) {
    // The user's own addresses still drop out of reply-all
    console.warn('Could not list the Email Account addresses', error)
  }
}
loadAccountAddresses()

// Every address of the user and of the site's mailboxes; reply-all leaves them out of the recipients
const ownAddresses = computed(() => [
  sessionUser,
  ...(user.doc?.user_emails || []).map((e) => e.email_id),
  ...accountAddresses.value,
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

defineExpose({
  editor,
  showEmailTemplateSelectorModal,
  openTemplateSelector,
  subject,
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
