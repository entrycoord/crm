<template>
  <Dialog
    v-model:open="open"
    :title="__('Move records to...')"
    :actions="actions"
    size="lg"
  >
    <template #default>
      <div v-if="status" class="flex min-w-0 flex-col gap-4">
        <p class="break-words text-p-base text-ink-gray-7">
          {{
            __(
              'Everything that refers to {0} moves to the status you choose, then {0} is deleted. This cannot be undone.',
              [label],
            )
          }}
        </p>

        <Link
          v-model="target"
          :doctype="doctype"
          :filters="{ name: ['!=', status.name] }"
          :label="__('Move to')"
          :placeholder="__('Choose a status')"
          @update:model-value="() => loadPreview()"
        />

        <div
          v-if="loading"
          class="flex items-center gap-2 text-p-sm text-ink-gray-6"
        >
          <LoadingIndicator class="size-4" />
          {{ __('Checking what refers to the status...') }}
        </div>
        <StatusReferences v-else-if="preview" :preview="preview" />

        <div
          v-if="change"
          class="flex min-w-0 items-start gap-2 rounded-5 border border-outline-amber-2 bg-surface-amber-1 p-3 text-p-sm text-ink-gray-8"
        >
          <LucideTriangleAlert class="mt-0.5 size-4 shrink-0" />
          <span class="break-words">
            {{
              __('The type changes from {0} to {1} for these records.', [
                __(change.from),
                __(change.to),
              ])
            }}
          </span>
        </div>

        <ErrorMessage v-if="error" :message="error" />
      </div>
    </template>
  </Dialog>
</template>

<script setup>
import LucideTriangleAlert from '~icons/lucide/triangle-alert'
import Link from '@/components/Controls/Link.vue'
import StatusReferences from './StatusReferences.vue'
import { statusFilterLabel } from '@/components/ConditionsFilter/statusFilter'
import {
  mergeReferences,
  serverMessage,
  typeChange,
} from '@/utils/statusSettings'
import { Dialog, ErrorMessage, LoadingIndicator } from 'frappe-ui'
import { computed, ref, watch } from 'vue'

const props = defineProps({
  status: { type: Object, default: null },
  doctype: { type: String, required: true },
  // (name, target) => Promise<preview>
  loadPreviewFor: { type: Function, required: true },
  // (name, target, expectedCount) => Promise
  merge: { type: Function, required: true },
})
const open = defineModel({ type: Boolean, default: false })

const target = ref('')
const preview = ref(null)
const loading = ref(false)
const merging = ref(false)
const error = ref('')
let requested = 0

const label = computed(() =>
  props.status ? statusFilterLabel(props.doctype, props.status.name, __) : '',
)
const total = computed(() => mergeReferences(preview.value).total)
const change = computed(() => typeChange(preview.value))
const ready = computed(
  () =>
    Boolean(target.value) && Boolean(preview.value?.target) && !loading.value,
)

watch(
  open,
  (isOpen) => {
    if (!isOpen) return
    target.value = ''
    preview.value = null
    error.value = ''
    loadPreview()
  },
  { immediate: true },
)

async function loadPreview(keepError = false) {
  if (!props.status) return
  const ticket = ++requested
  loading.value = true
  if (!keepError) error.value = ''
  try {
    const answer = await props.loadPreviewFor(props.status.name, target.value)
    if (ticket === requested) preview.value = answer
  } catch (e) {
    if (ticket !== requested) return
    // without the numbers nobody can confirm: the merge stays disabled
    preview.value = null
    error.value = serverMessage(
      e,
      __('Could not check what refers to the status.'),
    )
  } finally {
    if (ticket === requested) loading.value = false
  }
}

async function submit() {
  if (!ready.value || merging.value) return
  merging.value = true
  error.value = ''
  try {
    await props.merge(props.status.name, target.value, total.value)
    open.value = false
  } catch (e) {
    error.value = serverMessage(e, __('The statuses could not be joined.'))
    // the number may have changed while the dialog was open: show the current one
    await loadPreview(true)
  } finally {
    merging.value = false
  }
}

const actions = computed(() => [
  {
    label: ready.value
      ? __('Move {0} reference(s)', [total.value])
      : __('Move records'),
    variant: 'solid',
    theme: 'red',
    iconLeft: 'lucide-arrow-right-left',
    loading: merging.value,
    disabled: !ready.value,
    onClick: submit,
  },
])
</script>
