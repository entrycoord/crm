<template>
  <ul class="flex min-w-0 flex-col gap-2" data-checklist>
    <li v-for="row in rows" :key="row.key" class="min-w-0" data-checklist-item>
      <div class="flex min-w-0 items-start gap-2">
        <Checkbox
          class="mt-0.5 shrink-0"
          :modelValue="row.checked"
          :disabled="disabled || row.disabled"
          :aria-label="row.label"
          @update:modelValue="(checked) => setChecked(row, checked)"
        />
        <div class="min-w-0 flex-1">
          <div class="flex min-w-0 items-start gap-1.5">
            <span class="min-w-0 break-words text-base text-ink-gray-8">
              {{ row.label }}
            </span>
            <Tooltip v-if="row.icon" :text="row.iconTooltip">
              <span class="mt-0.5 inline-flex shrink-0" data-checklist-badge>
                <Icon :icon="row.icon" class="size-3.5 text-ink-gray-5" />
              </span>
            </Tooltip>
          </div>
          <p
            v-if="row.description"
            class="mt-0.5 min-w-0 break-words text-p-sm text-ink-gray-5"
          >
            {{ row.description }}
          </p>
        </div>
        <div v-if="row.noteEnabled" class="relative shrink-0">
          <Button
            variant="ghost"
            :icon="isOpen(row) ? 'lucide-chevron-up' : 'lucide-chevron-down'"
            :tooltip="__('Note')"
            :aria-label="__('Note')"
            :aria-expanded="isOpen(row)"
            @click="toggleNote(row)"
          />
          <span
            v-if="row.hasNote"
            class="pointer-events-none absolute right-1 top-1 size-1.5 rounded-full bg-surface-blue-6"
            data-checklist-note-dot
          />
        </div>
      </div>
      <!-- the editor of a row is built when the row is first opened, never before -->
      <div
        v-if="row.noteEnabled && opened[row.key]"
        v-show="isOpen(row)"
        class="mt-1.5 min-w-0 pl-6"
        data-checklist-note
      >
        <FormControl
          v-if="editorFailed"
          type="textarea"
          :rows="3"
          :value="row.note"
          :placeholder="__('Note')"
          :disabled="disabled || row.disabled"
          @change="(event) => setNote(row, event.target.value)"
        />
        <TextEditorControl
          v-else
          :value="row.note"
          :placeholder="__('Note')"
          :toolbar="compactToolbar"
          :disabled="disabled || row.disabled"
          editorClass="!min-h-[4.5rem]"
          @change="(html) => setNote(row, html)"
        />
      </div>
    </li>
  </ul>
</template>

<script setup>
import { computed, onErrorCaptured, reactive, ref } from 'vue'
import { Checkbox, FormControl, Tooltip } from 'frappe-ui'
import Icon from '@/components/Icon.vue'
import TextEditorControl from '@/components/Controls/TextEditorControl.vue'
import { compactToolbar } from '@/components/editor/config'
import { checklistRows, patchChecklistItem } from '@/utils/checklist'

// A list of items with a tick, a wrapped label, an optional icon badge (tooltip only, no text),
// a one-line description and a note that opens under the item in a small rich-text editor.
// Contract: .pi/feats/form-scripting/ui-actions-contract.md
const props = defineProps({
  // [{ key, label, checked, disabled, icon, iconTooltip, description, note, noteEnabled }]
  // any value is accepted: a script that passes something else gets an empty list, not an error
  items: { type: null, default: () => [] },
  disabled: { type: Boolean, default: false },
})

const emit = defineEmits(['change'])

const rows = computed(() => checklistRows(props.items))

// open state per row key; `opened` marks the rows whose editor has been built at least once
const open = reactive({})
const opened = reactive({})
const isOpen = (row) => Boolean(open[row.key])

function toggleNote(row) {
  open[row.key] = !open[row.key]
  if (open[row.key]) opened[row.key] = true
}

function setChecked(row, checked) {
  emit('change', patchChecklistItem(props.items, row.index, { checked }))
}

function setNote(row, note) {
  emit('change', patchChecklistItem(props.items, row.index, { note }))
}

// If the editor cannot start (a missing editor extension), notes fall back to a plain text box.
const editorFailed = ref(false)
onErrorCaptured((error) => {
  console.warn(
    'Checklist: the note editor failed, using a plain text box',
    error,
  )
  editorFailed.value = true
  return false
})
</script>
