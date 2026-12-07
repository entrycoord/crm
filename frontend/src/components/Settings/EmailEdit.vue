<template>
  <div class="flex flex-col h-full gap-4">
    <!-- title and desc -->
    <div role="heading" aria-level="1" class="flex justify-between gap-1">
      <h2 class="flex gap-2 text-2xl-semibold leading-none h-5 text-ink-gray-8">
        {{ __('Edit Email') }}
      </h2>
    </div>
    <div class="w-fit">
      <EmailProviderIcon
        :logo="emailIcon[accountData.service]"
        :label="accountData.service"
      />
    </div>
    <!-- banner for setting up email account -->
    <div
      v-if="hasHelp"
      class="flex items-center gap-2 p-2 rounded-5 ring-1 ring-outline-gray-3"
    >
      <CircleAlert
        class="size-6 text-ink-gray-4 w-min-5 w-max-5 min-h-5 max-w-5"
      />
      <div class="text-xs text-ink-gray-6 text-wrap">
        {{ info.description }}
        <a :href="helpUrl" target="_blank" rel="noopener" class="underline">
          {{ __('here') }}
        </a>
        .
      </div>
    </div>
    <!-- fields -->
    <div class="flex flex-col gap-4">
      <div class="grid grid-cols-1 gap-4">
        <div
          v-for="field in fields"
          :key="field.name"
          class="flex flex-col gap-1"
        >
          <FormControl
            v-model="state[field.name]"
            :label="field.label"
            :name="field.name"
            :type="field.type"
            :placeholder="field.placeholder"
          />
        </div>
      </div>
      <div class="grid grid-cols-2 gap-4">
        <template v-for="field in incomingOutgoingFields" :key="field.name">
          <div
            v-if="field.condition ? field.condition(state) : true"
            class="flex flex-col gap-1"
          >
            <FormControl
              v-model="state[field.name]"
              :label="field.label"
              :name="field.name"
              :type="field.type"
            />
            <p class="text-ink-gray-4 text-p-sm">{{ field.description }}</p>
          </div>
        </template>
      </div>
      <!-- hidden when the Email Account has no signature fields (customised away) -->
      <div v-if="hasSignatureFields" class="flex flex-col gap-2">
        <FormControl
          v-model="state.add_signature"
          type="checkbox"
          name="add_signature"
          :label="__('Add signature')"
        />
        <p class="text-ink-gray-4 text-p-sm">
          {{
            __(
              'If enabled, the signature below is added to emails sent from this account.',
            )
          }}
        </p>
        <RichTextField
          v-if="state.add_signature"
          editor-class="prose-sm min-h-28 max-w-full border rounded-b-6 border-t-0 p-2 border-outline-elevation-2"
          :content="state.signature"
          :placeholder="__('Write the signature of this account here.')"
          :fixed-menu="true"
          @change="(val) => (state.signature = val)"
        />
      </div>
      <ErrorMessage v-if="error" class="ml-1" :message="error" />
    </div>
    <!-- action buttons -->
    <div class="flex justify-between mt-auto">
      <Button
        iconLeft="lucide-arrow-left"
        :label="__('Back')"
        theme="gray"
        variant="outline"
        :disabled="loading"
        @click="emit('update:step', 'email-list')"
      />
      <Button
        iconLeft="lucide-check"
        :label="__('Update Account')"
        variant="solid"
        :loading="loading"
        @click="updateAccount"
      />
    </div>
  </div>
</template>

<script setup>
import { computed, reactive, ref } from 'vue'
import { call, toast } from 'frappe-ui'
import EmailProviderIcon from './EmailProviderIcon.vue'
import RichTextField from '@/components/RichTextField.vue'
import {
  emailIcon,
  allServices,
  popularProviderFields,
  customProviderFields,
  validateInputs,
  incomingOutgoingFields,
} from './emailConfig'
import CircleAlert from '~icons/lucide/circle-alert'
import { useHelpUrl } from '@/composables/useHelpUrl'

const props = defineProps({
  accountData: { type: Object, default: () => ({}) },
})

const emit = defineEmits(['update:step'])

const state = reactive({
  email_account_name: props.accountData.email_account_name || '',
  service: props.accountData.service || '',
  email_id: props.accountData.email_id || '',
  api_key: props.accountData?.api_key || null,
  api_secret: props.accountData?.api_secret || null,
  password: props.accountData?.password || null,
  frappe_mail_site: props.accountData?.frappe_mail_site || '',
  enable_incoming: props.accountData.enable_incoming || false,
  enable_outgoing: props.accountData.enable_outgoing || false,
  default_outgoing: props.accountData.default_outgoing || false,
  default_incoming: props.accountData.default_incoming || false,
  create_lead_from_incoming_email:
    props.accountData.create_lead_from_incoming_email || false,
  add_signature: Boolean(props.accountData.add_signature),
  signature: props.accountData.signature || '',
})

const hasSignatureFields = 'add_signature' in props.accountData

// the banner shows only when a help URL is configured
const { helpUrl, hasHelp } = useHelpUrl()
const info = {
  description: __('To know more about setting up email accounts, click'),
}

const isCustomService = computed(() => {
  return allServices.find((s) => s.name === props.accountData.service)?.custom
})

const fields = computed(() => {
  if (isCustomService.value) {
    return customProviderFields
  }
  return popularProviderFields
})

const error = ref()
const loading = ref(false)
async function updateAccount() {
  error.value = validateInputs(state, isCustomService.value)
  if (error.value) return
  const old = { ...props.accountData }
  const updatedEmailAccount = { ...state }
  if (!hasSignatureFields) {
    delete updatedEmailAccount.add_signature
    delete updatedEmailAccount.signature
  }

  const nameChanged =
    old.email_account_name !== updatedEmailAccount.email_account_name
  delete old.email_account_name
  delete updatedEmailAccount.email_account_name

  const otherFieldsChanged = isDirty.value
  const values = updatedEmailAccount

  if (!nameChanged && !otherFieldsChanged) {
    toast.info(__('No changes made'))
    return
  }

  if (nameChanged) {
    try {
      loading.value = true
      await callRenameDoc()
      succesHandler()
    } catch {
      errorHandler()
    }
  }
  if (otherFieldsChanged) {
    try {
      loading.value = true
      await callSetValue(values)
      succesHandler()
    } catch {
      errorHandler()
    }
  }
}

const isDirty = computed(() => {
  return (
    state.email_id !== props.accountData.email_id ||
    state.api_key !== props.accountData.api_key ||
    state.api_secret !== props.accountData.api_secret ||
    state.password !== props.accountData.password ||
    state.enable_incoming !== props.accountData.enable_incoming ||
    state.enable_outgoing !== props.accountData.enable_outgoing ||
    state.default_outgoing !== props.accountData.default_outgoing ||
    state.default_incoming !== props.accountData.default_incoming ||
    state.create_lead_from_incoming_email !==
      props.accountData.create_lead_from_incoming_email ||
    state.frappe_mail_site !== props.accountData.frappe_mail_site ||
    (hasSignatureFields &&
      (state.add_signature !== Boolean(props.accountData.add_signature) ||
        state.signature !== (props.accountData.signature || '')))
  )
})

async function callRenameDoc() {
  const d = await call('frappe.client.rename_doc', {
    doctype: 'Email Account',
    old_name: props.accountData.email_account_name,
    new_name: state.email_account_name,
  })
  return d
}

async function callSetValue(values) {
  const d = await call('frappe.client.set_value', {
    doctype: 'Email Account',
    name: state.email_account_name,
    fieldname: values,
  })
  return d.name
}

function succesHandler() {
  emit('update:step', 'email-list')
  toast.success(__('Email account updated successfully'))
}

function errorHandler() {
  loading.value = false
  error.value = __('Failed to update email account: invalid credentials')
}
</script>
