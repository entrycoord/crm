<template>
  <div
    class="flex h-full flex-col gap-6 px-4 py-4 md:px-6 md:py-8 text-ink-gray-8"
  >
    <SettingsPageHeader
      :title="__('System Defaults')"
      :description="
        __(
          'Set the currency, number, date and time formats used across your CRM.',
        )
      "
      class="px-2"
    >
      <template #actions>
        <Button
          v-if="settings.doc && isDirty"
          iconLeft="lucide-check"
          :label="__('Update')"
          variant="solid"
          :loading="settings.loading"
          @click="updateSettings"
        />
      </template>
    </SettingsPageHeader>

    <!-- a user who may not read System Settings (no page entry for him either) gets a note, never a blank page -->
    <div
      v-if="!settings.doc"
      class="flex flex-1 flex-col items-center justify-center gap-2 px-2 text-center text-ink-gray-6"
    >
      <LucideLock class="size-6" />
      <p class="text-p-base">
        {{
          settings.loading
            ? __('Loading...')
            : __('You do not have permission to change the system defaults.')
        }}
      </p>
    </div>
    <div v-else class="flex-1 flex flex-col overflow-y-auto">
      <div
        class="flex items-center justify-between py-3 px-2 flex-wrap gap-x-4 gap-y-2"
      >
        <div class="flex flex-col min-w-0 flex-1 basis-48">
          <div
            v-truncate-tip
            class="text-p-base-medium text-ink-gray-7 truncate"
          >
            {{ __('Currency') }}
          </div>
          <div class="text-p-sm text-ink-gray-5">
            {{
              __(
                'Defines the default currency for all records, can be overridden at the field level',
              )
            }}
          </div>
        </div>
        <div>
          <Link
            v-model="settings.doc.currency"
            doctype="Currency"
            class="w-24"
          />
        </div>
      </div>
      <div
        class="flex items-center justify-between py-3 px-2 flex-wrap gap-x-4 gap-y-2"
      >
        <div class="flex flex-col min-w-0 flex-1 basis-48">
          <div
            v-truncate-tip
            class="text-p-base-medium text-ink-gray-7 truncate"
          >
            {{ __('Currency Precision') }}
          </div>
          <div class="text-p-sm text-ink-gray-5">
            {{ __('Number of decimal places used for all currency values') }}
          </div>
        </div>
        <div>
          <Select
            v-model="settings.doc.currency_precision"
            :options="getOptions('currency_precision')"
            :placeholder="3"
            class="!w-16"
          />
        </div>
      </div>
      <div class="h-px border-t mx-2 border-outline-elevation-2" />
      <div
        class="flex items-center justify-between py-3 px-2 flex-wrap gap-x-4 gap-y-2"
      >
        <div class="flex flex-col min-w-0 flex-1 basis-48">
          <div
            v-truncate-tip
            class="text-p-base-medium text-ink-gray-7 truncate"
          >
            {{ __('Number Format') }}
          </div>
          <div class="text-p-sm text-ink-gray-5">
            {{
              __(
                'Controls how numbers are displayed (e.g., commas, decimal separators)',
              )
            }}
          </div>
        </div>
        <div>
          <Select
            v-model="settings.doc.number_format"
            :options="getOptions('number_format')"
            class="!w-32"
          />
        </div>
      </div>
      <div
        class="flex items-center justify-between py-3 px-2 flex-wrap gap-x-4 gap-y-2"
      >
        <div class="flex flex-col min-w-0 flex-1 basis-48">
          <div
            v-truncate-tip
            class="text-p-base-medium text-ink-gray-7 truncate"
          >
            {{ __('Float Precision') }}
          </div>
          <div class="text-p-sm text-ink-gray-5">
            {{ __('Number of decimal places for non-currency numeric fields') }}
          </div>
        </div>
        <div>
          <Select
            v-model="settings.doc.float_precision"
            :options="getOptions('float_precision')"
            :placeholder="3"
            class="!w-16"
          />
        </div>
      </div>
      <div class="h-px border-t mx-2 border-outline-elevation-2" />
      <div
        class="flex items-center justify-between py-3 px-2 flex-wrap gap-x-4 gap-y-2"
      >
        <div class="flex flex-col min-w-0 flex-1 basis-48">
          <div
            v-truncate-tip
            class="text-p-base-medium text-ink-gray-7 truncate"
          >
            {{ __('Date Format') }}
          </div>
          <div class="text-p-sm text-ink-gray-5">
            {{ __('Display format for dates across the system') }}
          </div>
        </div>
        <div>
          <Select
            v-model="settings.doc.date_format"
            :options="getOptions('date_format')"
            class="!w-32"
          />
        </div>
      </div>
      <div
        class="flex items-center justify-between py-3 px-2 flex-wrap gap-x-4 gap-y-2"
      >
        <div class="flex flex-col min-w-0 flex-1 basis-48">
          <div
            v-truncate-tip
            class="text-p-base-medium text-ink-gray-7 truncate"
          >
            {{ __('Time Format') }}
          </div>
          <div class="text-p-sm text-ink-gray-5">
            {{ __('Select whether to display time with or without seconds') }}
          </div>
        </div>
        <div>
          <Select
            v-model="settings.doc.time_format"
            :options="getOptions('time_format')"
            class="!w-28"
          />
        </div>
      </div>
    </div>
  </div>
</template>

<script setup>
import SettingsPageHeader from '@/components/Settings/SettingsPageHeader.vue'
import Link from '@/components/Controls/Link.vue'
import { getMeta } from '@/stores/meta'
import { Select, Button, toast, createDocumentResource } from 'frappe-ui'
import { computed } from 'vue'
import LucideLock from '~icons/lucide/lock'

const { getFields } = getMeta('System Settings')

const settings = createDocumentResource({
  doctype: 'System Settings',
  name: 'System Settings',
})

const isDirty = computed(() => {
  return JSON.stringify(settings.doc) !== JSON.stringify(settings.originalDoc)
})

function updateSettings() {
  settings.save.submit(null, {
    onSuccess: () => {
      toast.success(__('Settings updated successfully'))
    },
    onError(error) {
      const message = error?.messages?.[0] || __('Failed to save settings')
      toast.error(message)
    },
  })
}

const fieldsMeta = computed(() => getFields() || [])

function getOptions(fieldname) {
  const field = fieldsMeta.value.find((f) => f.fieldname === fieldname)
  return field?.options || []
}
</script>
