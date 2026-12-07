<template>
  <span
    v-if="readonly"
    class="flex size-7 shrink-0 items-center justify-center"
    :title="colorLabel"
  >
    <IndicatorIcon :class="parseColor(modelValue)" />
  </span>
  <Popover v-else side="bottom" align="start" bare>
    <template #trigger="{ open: isOpen }">
      <Button
        variant="ghost"
        size="sm"
        class="shrink-0 hover:!bg-surface-gray-2"
        :tooltip="__('Color')"
        :aria-label="__('Color')"
        :active="isOpen"
      >
        <IndicatorIcon :class="parseColor(modelValue)" />
      </Button>
    </template>
    <template #default="{ close }">
      <div
        class="my-1 flex max-w-[16rem] flex-wrap gap-1 rounded-6 bg-surface-elevation-2 p-2 shadow-2xl ring-1 ring-black ring-opacity-5"
        role="listbox"
        :aria-label="__('Color')"
      >
        <Button
          v-for="color in colors"
          :key="color"
          variant="ghost"
          size="sm"
          :tooltip="__(color)"
          :aria-label="__(color)"
          :aria-selected="color === modelValue"
          :active="color === modelValue"
          @click="pick(color, close)"
        >
          <IndicatorIcon :class="parseColor(color)" />
        </Button>
      </div>
    </template>
  </Popover>
</template>

<script setup>
import IndicatorIcon from '@/components/Icons/IndicatorIcon.vue'
import { parseColor } from '@/utils'
import { Button, Popover } from 'frappe-ui'
import { computed } from 'vue'

const props = defineProps({
  modelValue: { type: String, default: 'gray' },
  colors: { type: Array, default: () => [] },
  readonly: { type: Boolean, default: false },
})
const emit = defineEmits(['update:modelValue'])

const colorLabel = computed(() => __(props.modelValue))

function pick(color, close) {
  close?.()
  if (color !== props.modelValue) emit('update:modelValue', color)
}
</script>
