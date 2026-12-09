<template>
  <div class="flex h-full flex-col gap-6 px-4 py-4 md:px-6 md:py-8">
    <!-- Header -->
    <SettingsPageHeader
      :title="__('Telephony Settings')"
      :description="__('Configure telephony settings for your CRM.')"
      class="px-2"
    >
      <template #title-suffix>
        <Badge
          v-if="isDirty"
          :label="__('Not Saved')"
          variant="subtle"
          theme="amber"
        />
      </template>
      <template #actions>
        <Button
          v-if="isDirty"
          iconLeft="lucide-check"
          :loading="
            isNewDoc ? insertResource.loading : telephonyAgent.save?.loading
          "
          :label="__('Update')"
          variant="solid"
          @click="update"
        />
      </template>
    </SettingsPageHeader>

    <div v-if="telephonyAgent.doc" class="flex-1 flex flex-col overflow-y-auto">
      <div
        class="flex items-center justify-between py-3 pl-2 pr-1 flex-wrap gap-x-4 gap-y-2"
      >
        <div class="flex flex-col min-w-0 flex-1 basis-48">
          <div
            v-truncate-tip
            class="text-p-base-medium text-ink-gray-7 truncate"
          >
            {{ __('Default Medium') }}
          </div>
          <div class="text-p-sm text-ink-gray-5">
            {{ __('Default calling medium for logged-in user') }}
          </div>
        </div>
        <div class="flex items-center gap-1">
          <FormControl
            v-model="telephonyAgent.doc.default_medium"
            type="select"
            class="w-44 p-1"
            :options="[
              { label: __(''), value: '' },
              { label: __('Twilio'), value: 'Twilio' },
              { label: __('Exotel'), value: 'Exotel' },
            ]"
            :placeholder="__('Select Medium')"
          />
          <Button
            v-if="telephonyAgent.doc.default_medium"
            icon="lucide-x"
            :tooltip="__('Clear')"
            @click="telephonyAgent.doc.default_medium = ''"
          />
        </div>
      </div>
      <div
        v-if="isEnabled('twilio')"
        class="h-px border-t mx-2 border-outline-elevation-2"
      />
      <div
        v-if="isEnabled('twilio')"
        class="flex items-center justify-between py-3 pl-2 pr-1 flex-wrap gap-x-4 gap-y-2"
      >
        <div class="flex flex-col min-w-0 flex-1 basis-48">
          <div
            v-truncate-tip
            class="text-p-base-medium text-ink-gray-7 truncate"
          >
            {{ __('Twilio Number') }}
          </div>
          <div class="text-p-sm text-ink-gray-5">
            {{ __('Set the Twilio number to be used for outgoing calls.') }}
          </div>
        </div>
        <div>
          <FormControl
            v-model="telephonyAgent.doc.twilio_number"
            class="flex-1 truncate w-44 p-1"
            :placeholder="__('Enter Twilio Number')"
            :error="
              Boolean(telephonyAgent.doc.twilio_number) &&
              !validatePhone(telephonyAgent.doc.twilio_number)
                ? __('Enter a valid phone number')
                : undefined
            "
            placement="bottom-end"
          />
        </div>
      </div>
      <div
        v-if="isEnabled('exotel')"
        class="h-px border-t mx-2 border-outline-elevation-2"
      />
      <div
        v-if="isEnabled('exotel')"
        class="flex items-center justify-between py-3 pl-2 pr-1 flex-wrap gap-x-4 gap-y-2"
      >
        <div class="flex flex-col min-w-0 flex-1 basis-48">
          <div
            v-truncate-tip
            class="text-p-base-medium text-ink-gray-7 truncate"
          >
            {{ __('Exotel Number') }}
          </div>
          <div class="text-p-sm text-ink-gray-5">
            {{ __('Set the Exotel number to be used for outgoing calls.') }}
          </div>
        </div>
        <div>
          <FormControl
            v-model="telephonyAgent.doc.exotel_number"
            class="flex-1 truncate w-44 p-1"
            :placeholder="__('Enter Exotel Number')"
            :error="
              Boolean(telephonyAgent.doc.exotel_number) &&
              !validatePhone(telephonyAgent.doc.exotel_number)
                ? __('Enter a valid phone number')
                : undefined
            "
            placement="bottom-end"
          />
        </div>
      </div>
      <div
        v-if="isEnabled('exotel')"
        class="flex items-center justify-between py-3 pl-2 pr-1 flex-wrap gap-x-4 gap-y-2"
      >
        <div class="flex flex-col min-w-0 flex-1 basis-48">
          <div
            v-truncate-tip
            class="text-p-base-medium text-ink-gray-7 truncate"
          >
            {{ __('Personal Mobile Number') }}
          </div>
          <div class="text-p-sm text-ink-gray-5">
            {{
              __(
                'Enter your personal mobile number used by Exotel to make calls',
              )
            }}
          </div>
        </div>
        <div>
          <FormControl
            v-model="telephonyAgent.doc.mobile_no"
            class="flex-1 truncate w-44 p-1"
            :placeholder="__('Enter Personal Mobile Number')"
            :error="
              Boolean(telephonyAgent.doc.mobile_no) &&
              !validatePhone(telephonyAgent.doc.mobile_no)
                ? __('Enter a valid phone number')
                : undefined
            "
            placement="bottom-end"
          />
        </div>
      </div>

      <div
        v-if="isManager()"
        class="flex items-center justify-between text-lg-semibold text-ink-gray-8 mt-4 py-3 px-2"
      >
        {{ __('Integrations') }}
      </div>

      <div
        v-if="isManager()"
        class="flex items-center justify-between py-3 px-2"
      >
        <div class="flex flex-col gap-1">
          <span class="text-base-medium text-ink-gray-8">
            {{ __('Twilio') }}
          </span>
          <span class="text-p-sm text-ink-gray-6">
            {{
              __('Configure your Twilio telephony integration settings here')
            }}
          </span>
        </div>
        <Button
          iconLeft="lucide-settings"
          :label="
            isEnabled('twilio') ? __('Update Configuration') : __('Configure')
          "
          @click="emit('updateStep', 'twilio-settings')"
        />
      </div>

      <div
        v-if="isManager()"
        class="h-px border-t mx-2 border-outline-elevation-2"
      />

      <div
        v-if="isManager()"
        class="flex items-center justify-between py-3 px-2"
      >
        <div class="flex flex-col gap-1">
          <span class="text-base-medium text-ink-gray-8">
            {{ __('Exotel') }}
          </span>
          <span class="text-p-sm text-ink-gray-6">
            {{
              __('Configure your Exotel telephony integration settings here')
            }}
          </span>
        </div>
        <Button
          iconLeft="lucide-settings"
          :label="
            isEnabled('exotel') ? __('Update Configuration') : __('Configure')
          "
          @click="emit('updateStep', 'exotel-settings')"
        />
      </div>
    </div>
    <ErrorMessage
      :message="isNewDoc ? insertResource.error : telephonyAgent.save?.error"
    />
  </div>
</template>
<script setup>
import SettingsPageHeader from '@/components/Settings/SettingsPageHeader.vue'
import {
  FormControl,
  Badge,
  ErrorMessage,
  createResource,
  toast,
} from 'frappe-ui'
import { useTelephony } from '@/composables/telephony'
import { useDocument } from '@/data/document'
import { usersStore } from '@/stores/users'
import { validatePhone } from '@/utils'
import { ref, computed } from 'vue'

const { isEnabled } = useTelephony()

const emit = defineEmits(['updateStep'])

const { getUser, isManager } = usersStore()

// A user without a telephony agent yet starts a new, empty one. `TelephonySettings` has already
// asked whether it exists, so no request for a missing document is sent (it logs 404s).
const props = defineProps({
  agentExists: { type: Boolean, default: false },
})

const isNewDoc = ref(!props.agentExists)

const { document: telephonyAgent } = useDocument(
  'CRM Telephony Agent',
  props.agentExists ? getUser().name : '',
)

if (isNewDoc.value) {
  telephonyAgent.doc = {}
  telephonyAgent.originalDoc = {}
}

const insertResource = createResource({
  url: 'frappe.client.insert',
  onSuccess: (data) => {
    isNewDoc.value = false
    telephonyAgent.doc = data
    telephonyAgent.originalDoc = JSON.parse(JSON.stringify(data))
    toast.success(__('Document created successfully'))
  },
  onError: (err) => {
    err.messages?.forEach((msg) => toast.error(msg))
  },
})

function update() {
  if (!isDirty.value) return

  if (isNewDoc.value) {
    insertResource.submit({
      doc: {
        doctype: 'CRM Telephony Agent',
        user: getUser().name,
        ...telephonyAgent.doc,
      },
    })
  } else {
    telephonyAgent.save.submit()
  }
}

const isDirty = computed(() => {
  return (
    telephonyAgent.doc &&
    telephonyAgent.originalDoc &&
    JSON.stringify(telephonyAgent.doc) !==
      JSON.stringify(telephonyAgent.originalDoc)
  )
})
</script>
