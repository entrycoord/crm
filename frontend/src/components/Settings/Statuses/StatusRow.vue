<template>
  <div
    class="status-row flex min-w-0 flex-wrap items-center gap-x-2 gap-y-1.5 rounded-5 border border-outline-gray-2 bg-surface-base px-2 py-1.5"
    :data-status="status.name"
  >
    <span
      v-if="editable"
      class="status-drag-handle flex size-6 shrink-0 cursor-grab items-center justify-center text-ink-gray-4 active:cursor-grabbing"
      :title="__('Drag to change the order')"
      aria-hidden="true"
    >
      <LucideGripVertical class="size-4" />
    </span>
    <span v-else class="size-1 shrink-0" />

    <StatusColorPicker
      :model-value="status.color"
      :colors="colors"
      :readonly="!editable"
      @update:model-value="(color) => emit('update', { color })"
    />

    <div class="flex min-w-0 flex-1 basis-28 items-center gap-2">
      <span
        v-truncate-tip
        class="min-w-0 truncate text-base font-medium text-ink-gray-8"
      >
        {{ label }}
      </span>
      <Badge
        v-if="isDefault"
        class="shrink-0"
        theme="blue"
        variant="subtle"
        size="sm"
        :label="__('Start status')"
        :title="__('New records start in this status')"
      />
    </div>

    <div v-if="editable" class="w-32 shrink-0">
      <FormControl
        type="select"
        size="sm"
        variant="outline"
        :model-value="status.type"
        :options="typeOptions"
        :aria-label="__('Type')"
        @update:model-value="
          (type) => type !== status.type && emit('update', { type })
        "
      />
    </div>
    <span v-else class="w-32 shrink-0 truncate text-sm text-ink-gray-6">
      {{ __(status.type) }}
    </span>

    <template v-if="hasProbability">
      <div v-if="editable" class="w-20 shrink-0">
        <FormControl
          type="number"
          size="sm"
          variant="outline"
          :min="0"
          :max="100"
          :model-value="status.probability"
          :aria-label="__('Probability')"
          :title="__('Probability')"
          @change="onProbability"
        />
      </div>
      <span v-else class="w-20 shrink-0 text-sm text-ink-gray-6">
        {{ status.probability }}%
      </span>
    </template>

    <Badge
      v-if="status.used !== null"
      class="min-w-11 shrink-0 justify-center"
      theme="gray"
      variant="subtle"
      size="sm"
      :label="String(status.used)"
      :title="usedTitle"
    >
      <template #prefix>
        <LucideFileText class="size-3" />
      </template>
    </Badge>

    <div v-if="editable" class="ml-auto flex shrink-0 items-center">
      <Button
        v-if="can.write"
        variant="ghost"
        size="sm"
        icon="lucide-pencil"
        :tooltip="__('Rename')"
        :aria-label="__('Rename')"
        @click="emit('rename')"
      />
      <Button
        v-if="can.write && can.delete"
        variant="ghost"
        size="sm"
        icon="lucide-arrow-right-left"
        :tooltip="__('Move records to...')"
        :aria-label="__('Move records to...')"
        @click="emit('merge')"
      />
      <Button
        v-if="can.delete"
        variant="ghost"
        size="sm"
        icon="lucide-trash-2"
        :disabled="!deletable"
        :tooltip="deleteTooltip"
        :aria-label="__('Delete')"
        @click="emit('delete')"
      />
    </div>
  </div>
</template>

<script setup>
import LucideFileText from '~icons/lucide/file-text'
import LucideGripVertical from '~icons/lucide/grip-vertical'
import StatusColorPicker from './StatusColorPicker.vue'
import { statusFilterLabel } from '@/components/ConditionsFilter/statusFilter'
import { canDeleteStatus } from '@/utils/statusSettings'
import { Badge, Button, FormControl } from 'frappe-ui'
import { computed } from 'vue'

const props = defineProps({
  status: { type: Object, required: true },
  statuses: { type: Array, default: () => [] },
  doctype: { type: String, required: true },
  colors: { type: Array, default: () => [] },
  types: { type: Array, default: () => [] },
  hasProbability: { type: Boolean, default: false },
  isDefault: { type: Boolean, default: false },
  can: { type: Object, default: () => ({}) },
})
const emit = defineEmits(['update', 'rename', 'merge', 'delete'])

const editable = computed(() => Boolean(props.can.write))
const label = computed(() =>
  statusFilterLabel(props.doctype, props.status.name, __),
)
const typeOptions = computed(() =>
  props.types.map((type) => ({ label: __(type), value: type })),
)
const deletable = computed(() => canDeleteStatus(props.status, props.statuses))
const usedTitle = computed(() =>
  __('{0} record(s) have this status', [props.status.used]),
)
const deleteTooltip = computed(() => {
  if (deletable.value) return __('Delete')
  if (props.statuses.length <= 1)
    return __('The last status cannot be deleted.')
  return __('In use: move its records to another status first')
})

function onProbability(event) {
  const value = Number(event?.target?.value ?? event)
  if (Number.isNaN(value) || value === props.status.probability) return
  emit('update', { probability: Math.min(100, Math.max(0, Math.round(value))) })
}
</script>
