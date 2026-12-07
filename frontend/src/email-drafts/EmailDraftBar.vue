<template>
  <div
    v-if="bar"
    class="mx-4 mt-2 flex flex-wrap items-center gap-x-3 gap-y-2 rounded-6 border px-3 py-2"
    :class="
      bar.warn
        ? 'border-outline-amber-2 bg-surface-amber-1'
        : 'border-outline-gray-2 bg-surface-gray-1'
    "
    data-testid="email-draft-bar"
    :data-bar="bar.id"
  >
    <component
      :is="bar.icon"
      class="size-4 shrink-0"
      :class="bar.warn ? 'text-ink-amber-8' : 'text-ink-gray-5'"
    />
    <p
      class="min-w-0 flex-1 basis-48 break-words text-p-sm"
      :class="bar.warn ? 'text-ink-amber-8' : 'text-ink-gray-7'"
    >
      {{ bar.text }}
    </p>
    <div class="flex shrink-0 flex-wrap gap-1.5">
      <Tooltip
        v-for="action in bar.actions"
        :key="action.label"
        :text="action.hint"
      >
        <Button
          size="sm"
          :label="action.label"
          :icon-left="action.icon"
          @click="action.run"
        />
      </Tooltip>
    </div>
  </div>
</template>

<script setup>
import { Button, Tooltip } from 'frappe-ui'
import { computed } from 'vue'
import LucideFilePenLine from '~icons/lucide/file-pen-line'
import LucideTriangleAlert from '~icons/lucide/triangle-alert'
import { failureText } from './failureText'

// What the email box says about its draft: a conflict, a draft that vanished, a failing save, or the other drafts
// of the record (only while nothing is typed).
const props = defineProps({
  // the object `useEmailDraft` returns
  drafts: { type: Object, required: true },
  // nothing typed yet: the hint about other drafts shows only then
  composerEmpty: { type: Boolean, default: false },
})
const emit = defineEmits(['open-list'])

const bar = computed(() => {
  const { drafts } = props
  if (!drafts.active.value) return null
  const state = drafts.state.value

  if (state.status === 'conflict') {
    return {
      id: 'conflict',
      warn: true,
      icon: LucideTriangleAlert,
      text: __(
        'This draft was changed elsewhere (another tab or device). Nothing was overwritten.',
      ),
      actions: [
        {
          label: __('Load their version'),
          icon: 'lucide-download',
          hint: __('Show the other version here and drop what you wrote'),
          run: () => drafts.loadServerVersion(),
        },
        {
          label: __('Save as copy'),
          icon: 'lucide-copy-plus',
          hint: __('Keep your text as a new draft; the other version stays'),
          run: () => drafts.saveAsCopy(),
        },
      ],
    }
  }
  if (state.status === 'gone') {
    return {
      id: 'gone',
      warn: true,
      icon: LucideTriangleAlert,
      text: __(
        'This draft no longer exists on the server (sent or deleted elsewhere). Your text is still here.',
      ),
      actions: [
        {
          label: __('Save as new draft'),
          icon: 'lucide-copy-plus',
          hint: __('Keep your text as a new draft'),
          run: () => drafts.saveAsCopy(),
        },
      ],
    }
  }
  if (
    state.status === 'error' &&
    state.error &&
    (state.persistentFailure || !state.error.retryable)
  ) {
    return {
      id: 'error',
      warn: true,
      icon: LucideTriangleAlert,
      text:
        failureText(state.error.kind, state.error.reason) +
        ' ' +
        __('Your text is kept in this browser.'),
      actions: [
        {
          label: __('Try again'),
          icon: 'lucide-refresh-cw',
          hint: __('Save the draft now'),
          run: () => drafts.saveNow(),
        },
      ],
    }
  }
  const others = drafts.otherDrafts.value
  if (props.composerEmpty && !state.name && others > 0) {
    return {
      id: 'others',
      warn: false,
      icon: LucideFilePenLine,
      text:
        others === 1
          ? __('You have 1 draft on this record.')
          : __('You have {0} drafts on this record.', [others]),
      actions: [
        {
          label: __('Open drafts'),
          icon: 'lucide-file-pen-line',
          hint: __('Choose a draft to continue'),
          run: () => emit('open-list'),
        },
      ],
    }
  }
  return null
})
</script>
