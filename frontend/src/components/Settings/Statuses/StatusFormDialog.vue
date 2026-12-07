<template>
  <Dialog
    v-model:open="open"
    :title="__('Add status')"
    :actions="actions"
    size="md"
  >
    <template #default>
      <div class="flex min-w-0 flex-col gap-4">
        <FormControl
          v-model="name"
          type="text"
          variant="outline"
          :label="__('Name')"
          :placeholder="__('Name of the status')"
          autofocus
          @keydown.enter.prevent="submit"
        />
        <div class="flex min-w-0 items-end gap-3">
          <div class="flex min-w-0 flex-1 flex-col gap-1.5">
            <span class="text-xs text-ink-gray-5">{{ __('Color') }}</span>
            <div>
              <StatusColorPicker v-model="color" :colors="colors" />
            </div>
          </div>
          <div class="min-w-0 flex-1">
            <FormControl
              v-model="type"
              type="select"
              variant="outline"
              :label="__('Type')"
              :options="typeOptions"
            />
          </div>
          <div v-if="hasProbability" class="w-24 shrink-0">
            <FormControl
              v-model="probability"
              type="number"
              variant="outline"
              :min="0"
              :max="100"
              :label="__('Probability')"
            />
          </div>
        </div>
        <p class="text-p-sm text-ink-gray-6">
          {{
            __(
              'The new status is added at the end of the list and appears as a column on the kanban boards.',
            )
          }}
        </p>
        <ErrorMessage v-if="error" :message="error" />
      </div>
    </template>
  </Dialog>
</template>

<script setup>
import StatusColorPicker from './StatusColorPicker.vue'
import { serverMessage } from '@/utils/statusSettings'
import { Dialog, ErrorMessage, FormControl } from 'frappe-ui'
import { computed, ref, watch } from 'vue'

const props = defineProps({
  colors: { type: Array, default: () => [] },
  types: { type: Array, default: () => [] },
  hasProbability: { type: Boolean, default: false },
  // (values) => Promise: the page does the call, the dialog shows what went wrong
  save: { type: Function, required: true },
})
const open = defineModel({ type: Boolean, default: false })

const name = ref('')
const color = ref('gray')
const type = ref('Open')
const probability = ref(0)
const error = ref('')
const saving = ref(false)

const typeOptions = computed(() =>
  props.types.map((value) => ({ label: __(value), value })),
)

watch(open, (isOpen) => {
  if (!isOpen) return
  name.value = ''
  color.value = 'gray'
  type.value = 'Open'
  probability.value = 0
  error.value = ''
})

async function submit() {
  if (saving.value) return
  error.value = ''
  if (!name.value.trim()) {
    error.value = __('The status needs a name.')
    return
  }
  saving.value = true
  try {
    await props.save({
      name: name.value,
      color: color.value,
      type: type.value,
      ...(props.hasProbability ? { probability: probability.value } : {}),
    })
    open.value = false
  } catch (e) {
    error.value = serverMessage(e, __('The status could not be added.'))
  } finally {
    saving.value = false
  }
}

const actions = computed(() => [
  {
    label: __('Add status'),
    variant: 'solid',
    iconLeft: 'lucide-plus',
    loading: saving.value,
    onClick: submit,
  },
])
</script>
