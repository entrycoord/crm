<template>
  <Dialog
    v-model:open="open"
    :title="__('Delete status')"
    :actions="actions"
    size="md"
  >
    <template #default>
      <div v-if="status" class="flex min-w-0 flex-col gap-4">
        <p class="break-words text-p-base text-ink-gray-7">
          {{
            __(
              'Delete the status {0}? Nothing uses it. This cannot be undone.',
              [label],
            )
          }}
        </p>
        <div
          v-if="loading"
          class="flex items-center gap-2 text-p-sm text-ink-gray-6"
        >
          <LoadingIndicator class="size-4" />
          {{ __('Checking what refers to the status...') }}
        </div>
        <StatusReferences v-else-if="preview" :preview="preview" />
        <ErrorMessage v-if="error" :message="error" />
      </div>
    </template>
  </Dialog>
</template>

<script setup>
import StatusReferences from './StatusReferences.vue'
import { statusFilterLabel } from '@/components/ConditionsFilter/statusFilter'
import { mergeReferences, serverMessage } from '@/utils/statusSettings'
import { Dialog, ErrorMessage, LoadingIndicator } from 'frappe-ui'
import { computed, ref, watch } from 'vue'

const props = defineProps({
  status: { type: Object, default: null },
  doctype: { type: String, required: true },
  loadPreviewFor: { type: Function, required: true },
  // (name) => Promise
  remove: { type: Function, required: true },
})
const open = defineModel({ type: Boolean, default: false })

const preview = ref(null)
const loading = ref(false)
const deleting = ref(false)
const error = ref('')

const label = computed(() =>
  props.status ? statusFilterLabel(props.doctype, props.status.name, __) : '',
)
// something started to use the status while the dialog was open: the server refuses too
const stillUnused = computed(
  () => !preview.value || mergeReferences(preview.value).total === 0,
)

watch(
  open,
  async (isOpen) => {
    if (!isOpen || !props.status) return
    preview.value = null
    error.value = ''
    loading.value = true
    try {
      preview.value = await props.loadPreviewFor(props.status.name, null)
    } catch (e) {
      error.value = serverMessage(
        e,
        __('Could not check what refers to the status.'),
      )
    } finally {
      loading.value = false
    }
  },
  { immediate: true },
)

async function submit() {
  if (deleting.value || loading.value || !stillUnused.value) return
  deleting.value = true
  error.value = ''
  try {
    await props.remove(props.status.name)
    open.value = false
  } catch (e) {
    error.value = serverMessage(e, __('The status could not be deleted.'))
  } finally {
    deleting.value = false
  }
}

const actions = computed(() => [
  {
    label: __('Delete'),
    variant: 'solid',
    theme: 'red',
    iconLeft: 'lucide-trash-2',
    loading: deleting.value,
    disabled:
      loading.value ||
      !stillUnused.value ||
      Boolean(error.value && !preview.value),
    onClick: submit,
  },
])
</script>
