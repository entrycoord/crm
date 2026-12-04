<template>
  <span v-if="enabled" class="ml-1 inline-flex min-w-0 items-center">
    <TextInput
      v-if="editing"
      ref="inputRef"
      v-model="draft"
      size="sm"
      variant="subtle"
      class="w-40"
      :placeholder="__('Label')"
      :maxlength="140"
      @blur="save"
      @keydown.enter.prevent="$event.target.blur()"
      @keydown.esc.stop="cancel"
    />
    <button
      v-else
      type="button"
      class="truncate rounded px-1 text-sm hover:bg-surface-gray-2"
      :class="label ? 'text-ink-gray-5' : 'text-ink-gray-4'"
      :title="__('Edit label')"
      @click.stop="edit"
    >
      {{ label || __('Add label') }}
    </button>
  </span>
  <span
    v-else-if="label && supported"
    class="ml-1 truncate text-sm text-ink-gray-5"
  >
    {{ label }}
  </span>
</template>

<script setup>
import { saveContactLabel } from '@/composables/useContactLabels'
import { TextInput, toast } from 'frappe-ui'
import { computed, nextTick, ref } from 'vue'

// The label of an email address (`field` "email") or phone number ("phone") of a contact.
// Rendered only when the server says labels are supported for it; editable when `editable` is set.
const props = defineProps({
  contact: { type: String, required: true },
  field: { type: String, required: true },
  value: { type: String, default: '' },
  label: { type: String, default: '' },
  supported: { type: Boolean, default: false },
  editable: { type: Boolean, default: true },
})
const emit = defineEmits(['saved'])

const enabled = computed(() => props.supported && props.editable && props.value)
const editing = ref(false)
const draft = ref('')
const inputRef = ref(null)

function edit() {
  draft.value = props.label || ''
  editing.value = true
  nextTick(() => inputRef.value?.focus())
}

function cancel() {
  editing.value = false
}

async function save() {
  if (!editing.value) return
  editing.value = false
  const label = draft.value.trim()
  if (label === (props.label || '')) return
  try {
    await saveContactLabel(props.contact, props.field, props.value, label)
    emit('saved', label)
  } catch (error) {
    toast.error(error?.messages?.[0] || __('Could not save the label'))
  }
}
</script>
