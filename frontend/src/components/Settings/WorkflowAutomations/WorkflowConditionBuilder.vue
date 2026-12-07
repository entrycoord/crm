<template>
  <!-- With the Meta in hand the builder gets the translated field list; until then (or if
       it can't be loaded) it loads and reports the Meta itself, as before. -->
  <ConditionBuilder
    :key="fields ? 'translated' : 'meta'"
    :model-value="modelValue"
    :doctype="doctype"
    :fields="fields"
    :max-depth="maxDepth"
    :bordered="bordered"
    @update:model-value="$emit('update:modelValue', $event)"
  />
</template>

<script setup>
import { ConditionBuilder } from '@framework/ui/components/ConditionBuilder'
import { useDoctypeMeta } from '@framework/ui/composables/useDoctypeMeta'
import { computed } from 'vue'
import { translatedFilterFields } from './workflowFilterFields'

const props = defineProps({
  modelValue: { type: Object, required: true },
  doctype: { type: String, default: '' },
  maxDepth: { type: Number, default: 2 },
  bordered: { type: String, default: 'all' },
})

defineEmits(['update:modelValue'])

// One DocType per instance (the parent keys it by DocType), like the builder's own Meta lookup.
const meta = props.doctype ? useDoctypeMeta(props.doctype) : null
const fields = computed(() => {
  const loaded = meta?.meta.value
  if (!loaded) return undefined
  // an empty list means the framework could not build one: let the builder do it itself
  const translated = translatedFilterFields(loaded.fields, props.doctype)
  return translated.length ? translated : undefined
})
</script>
