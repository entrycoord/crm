<template>
  <Button
    :label="action.iconOnly ? undefined : __(action.label)"
    :variant="action.variant"
    :theme="action.theme"
    :icon="action.iconOnly ? icon : undefined"
    :iconLeft="action.iconOnly ? undefined : icon"
    :iconRight="iconRight"
    :tooltip="tooltip"
    :aria-label="action.iconOnly ? tooltip : undefined"
    :disabled="action.disabled"
    :loading="action.loading"
    @click="action.onClick"
  />
</template>

<script setup>
import { computed } from 'vue'
import { spriteIcon } from '@/utils/spriteIcon'

// One button of the formDialog row (contract: .pi/feats/form-scripting/ui-actions-contract.md).
// The icon names come from Form Scripts at runtime, so they render from the sprite.
const props = defineProps({
  action: { type: Object, required: true },
})

const icon = computed(() => spriteIcon(props.action.icon))
const iconRight = computed(() =>
  props.action.iconOnly ? undefined : spriteIcon(props.action.iconRight),
)
const tooltip = computed(() => {
  const text = props.action.tooltip
  return text ? __(text) : undefined
})
</script>
