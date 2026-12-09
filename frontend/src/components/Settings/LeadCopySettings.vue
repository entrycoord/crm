<template>
  <div class="h-px border-t mx-2 border-outline-gray-modals" />
  <div
    class="flex items-center justify-between py-3 px-2 flex-wrap gap-x-4 gap-y-2"
  >
    <div class="flex flex-col min-w-0 flex-1 basis-48">
      <div v-truncate-tip class="text-p-base-medium text-ink-gray-7 truncate">
        {{ __('Allow copying a lead') }}
      </div>
      <div class="text-p-sm text-ink-gray-5">
        {{
          __(
            'Adds a Copy action to the lead page. A copy starts with its own status and without the history of the lead; it is marked with the lead it was copied from.',
          )
        }}
      </div>
    </div>
    <div>
      <Switch
        v-model="settings.doc.enable_lead_copy"
        size="sm"
        @click.stop="toggleCopy"
      />
    </div>
  </div>
  <div
    v-if="settings.doc.enable_lead_copy"
    class="flex flex-col gap-2 py-3 px-2"
  >
    <div class="flex flex-col min-w-0">
      <div v-truncate-tip class="text-p-base-medium text-ink-gray-7 truncate">
        {{ __('Fields asked when copying') }}
      </div>
      <div class="text-p-sm text-ink-gray-5">
        {{
          __(
            'The Copy dialog asks about these fields of the lead (for example the product variant); every other field is copied as it is.',
          )
        }}
      </div>
    </div>
    <ul v-if="rows.length" class="flex flex-col gap-1">
      <li
        v-for="row in rows"
        :key="row.field_name"
        class="flex items-center justify-between gap-2 rounded px-2 py-1 bg-surface-gray-1"
      >
        <span class="flex min-w-0 items-center gap-1.5 text-p-base">
          <LucideTriangleAlert
            v-if="row.missing"
            class="h-4 w-4 shrink-0 text-ink-amber-3"
          />
          <span v-truncate-tip class="truncate text-ink-gray-8">
            {{ row.label }}
          </span>
        </span>
        <Button
          variant="ghost"
          icon="lucide-x"
          :tooltip="__('Remove')"
          @click="remove(row.field_name)"
        />
      </li>
    </ul>
    <FormControl
      v-if="addOptions.length > 1"
      type="select"
      class="w-full"
      :modelValue="''"
      :options="addOptions"
      @update:modelValue="add"
    />
  </div>
</template>

<script setup>
import { reloadCanCopyLead } from '@/composables/leadCopy'
import { getSettings } from '@/stores/settings'
import { Button, FormControl, Switch, createResource, toast } from 'frappe-ui'
import { computed } from 'vue'
import LucideTriangleAlert from '~icons/lucide/triangle-alert'

const { _settings: settings } = getSettings()

const choices = createResource({
  url: 'crm.api.lead_copy.get_lead_copy_field_choices',
  auto: true,
  cache: 'Lead Copy Field Choices',
})

const labelOf = computed(() =>
  Object.fromEntries((choices.data || []).map((c) => [c.fieldname, c.label])),
)

// A field of the setting that the lead no longer has is shown (so it can be removed) and marked, not hidden
const rows = computed(() =>
  (settings.doc.lead_copy_fields || []).map((row) => {
    const label = labelOf.value[row.field_name]
    return {
      field_name: row.field_name,
      missing: choices.data && !label,
      label: label || __('{0} (no longer available)', [row.field_name]),
    }
  }),
)

const addOptions = computed(() => {
  const chosen = new Set(rows.value.map((row) => row.field_name))
  return [
    { label: __('Add a field'), value: '' },
    ...(choices.data || [])
      .filter((c) => !chosen.has(c.fieldname))
      .map((c) => ({ label: c.label, value: c.fieldname })),
  ]
})

function save(message) {
  settings.save.submit(null, {
    onSuccess: () => {
      toast.success(message)
      reloadCanCopyLead()
    },
    onError: (error) =>
      toast.error(error?.messages?.[0] || __('Failed to save settings')),
  })
}

function toggleCopy() {
  save(
    settings.doc.enable_lead_copy
      ? __('Setting enabled successfully')
      : __('Setting disabled successfully'),
  )
}

function add(fieldname) {
  if (!fieldname) return
  settings.doc.lead_copy_fields = [
    ...(settings.doc.lead_copy_fields || []),
    { field_name: fieldname },
  ]
  save(__('Setting updated successfully'))
}

function remove(fieldname) {
  settings.doc.lead_copy_fields = (settings.doc.lead_copy_fields || []).filter(
    (row) => row.field_name !== fieldname,
  )
  save(__('Setting updated successfully'))
}
</script>
