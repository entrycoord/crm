<template>
  <Dialog
    v-model:open="open"
    :title="__('Rename status')"
    :actions="actions"
    size="md"
  >
    <template #default>
      <div class="flex min-w-0 flex-col gap-4">
        <FormControl
          v-model="newName"
          type="text"
          variant="outline"
          :label="__('Name')"
          autofocus
          @keydown.enter.prevent="submit"
        />
        <p class="text-p-sm text-ink-gray-6">
          {{
            __(
              'Records, kanban boards, saved views, translations and automations that refer to the status follow the new name.',
            )
          }}
        </p>
        <p v-if="used" class="text-p-sm text-ink-gray-7">
          {{ __('{0} record(s) have this status', [used]) }}
        </p>
        <ErrorMessage v-if="error" :message="error" />
      </div>
    </template>
  </Dialog>
</template>

<script setup>
import { serverMessage } from '@/utils/statusSettings'
import { Dialog, ErrorMessage, FormControl } from 'frappe-ui'
import { computed, ref, watch } from 'vue'

const props = defineProps({
  status: { type: Object, default: null },
  // (name, newName) => Promise
  save: { type: Function, required: true },
})
const open = defineModel({ type: Boolean, default: false })

const newName = ref('')
const error = ref('')
const saving = ref(false)
const used = computed(() => props.status?.used || 0)

watch(open, (isOpen) => {
  if (!isOpen) return
  newName.value = props.status?.name || ''
  error.value = ''
})

async function submit() {
  if (saving.value || !props.status) return
  error.value = ''
  if (!newName.value.trim()) {
    error.value = __('The status needs a name.')
    return
  }
  if (newName.value.trim() === props.status.name) {
    open.value = false
    return
  }
  saving.value = true
  try {
    await props.save(props.status.name, newName.value)
    open.value = false
  } catch (e) {
    error.value = serverMessage(e, __('The status could not be renamed.'))
  } finally {
    saving.value = false
  }
}

const actions = computed(() => [
  {
    label: __('Rename'),
    variant: 'solid',
    iconLeft: 'lucide-pencil',
    loading: saving.value,
    onClick: submit,
  },
])
</script>
