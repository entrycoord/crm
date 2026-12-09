<template>
  <div class="h-px border-t mx-2 border-outline-gray-modals" />
  <div
    class="flex items-center justify-between py-3 px-2 flex-wrap gap-x-4 gap-y-2"
  >
    <div class="flex flex-col min-w-0 flex-1 basis-48">
      <div v-truncate-tip class="text-p-base-medium text-ink-gray-7 truncate">
        {{ __('Converted leads in lists') }}
      </div>
      <div class="text-p-sm text-ink-gray-5">
        {{
          __(
            'Hide: a lead that was converted into a deal leaves the lead list and the kanban (the standard behaviour). Show: it stays in the lists, in the column of its status, and Converted can be used as a quick filter.',
          )
        }}
      </div>
    </div>
    <div>
      <FormControl
        type="select"
        class="w-40"
        :modelValue="settings.doc.converted_leads_in_list || 'Hide'"
        :options="options"
        @update:modelValue="change"
      />
    </div>
  </div>
</template>

<script setup>
import { setConvertedLeadsInList } from '@/composables/useConvertedLeads'
import { getSettings } from '@/stores/settings'
import { FormControl, toast } from 'frappe-ui'

const { _settings: settings } = getSettings()

const options = [
  { label: __('Hide'), value: 'Hide' },
  { label: __('Show'), value: 'Show' },
]

function change(value) {
  settings.doc.converted_leads_in_list = value
  settings.save.submit(null, {
    onSuccess: () => {
      setConvertedLeadsInList(value)
      toast.success(__('Setting updated successfully'))
    },
    onError: (error) =>
      toast.error(error?.messages?.[0] || __('Failed to save settings')),
  })
}
</script>
