<template>
  <div class="flex min-w-0 flex-col gap-3">
    <ul v-if="rows.length" class="flex min-w-0 flex-col gap-1.5">
      <li
        v-for="row in rows"
        :key="row.key"
        class="flex min-w-0 items-start gap-2 text-p-base text-ink-gray-8"
      >
        <component
          :is="row.icon"
          class="mt-0.5 size-4 shrink-0 text-ink-gray-5"
        />
        <span class="min-w-0 flex-1 break-words">
          {{ row.label }}
          <span v-if="row.hint" class="text-ink-gray-5">· {{ row.hint }}</span>
        </span>
        <span class="shrink-0 font-medium tabular-nums">{{ row.count }}</span>
      </li>
    </ul>
    <p v-else class="text-p-base text-ink-gray-6">
      {{ __('Nothing refers to this status.') }}
    </p>

    <div
      v-if="refs.textPlaces.length"
      class="flex min-w-0 flex-col gap-1 rounded-5 border border-outline-amber-2 bg-surface-amber-1 p-3 text-p-sm text-ink-gray-8"
    >
      <span class="flex items-center gap-1.5 font-medium">
        <LucideTriangleAlert class="size-4 shrink-0" />
        {{
          __(
            'These are NOT changed automatically (the name is written in text):',
          )
        }}
      </span>
      <ul class="ml-5 list-disc break-words">
        <li v-for="place in refs.textPlaces" :key="place.key">
          {{ place.label }}: {{ place.names.join(', ')
          }}<span v-if="place.more">…</span>
        </li>
      </ul>
    </div>
  </div>
</template>

<script setup>
import LucideColumns3 from '~icons/lucide/columns-3'
import LucideFileText from '~icons/lucide/file-text'
import LucideLanguages from '~icons/lucide/languages'
import LucideLink from '~icons/lucide/link'
import LucideTriangleAlert from '~icons/lucide/triangle-alert'
import { mergeReferences, referenceHint } from '@/utils/statusSettings'
import { computed } from 'vue'

const props = defineProps({
  // the answer of crm.api.status_settings.get_merge_preview
  preview: { type: Object, default: null },
})

const refs = computed(() => mergeReferences(props.preview))

const rows = computed(() => {
  const list = []
  refs.value.records.forEach((row) =>
    list.push({
      ...row,
      icon: LucideFileText,
      hint: referenceHint(row.names, row.count),
    }),
  )
  refs.value.extensions.forEach((row) =>
    list.push({
      ...row,
      icon: LucideLink,
      hint: referenceHint(row.names, row.count),
    }),
  )
  if (refs.value.views.length) {
    list.push({
      key: 'views',
      label: __('Saved views and kanban boards'),
      count: refs.value.views.length,
      icon: LucideColumns3,
      hint: referenceHint(
        refs.value.views.map((view) => view.label),
        refs.value.views.length,
      ),
    })
  }
  if (refs.value.translations) {
    list.push({
      key: 'translations',
      label: __('Translations of the name'),
      count: refs.value.translations,
      icon: LucideLanguages,
      hint: '',
    })
  }
  return list
})
</script>
