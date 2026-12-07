<template>
  <!-- Host of one record tab that another app contributes (hook `crm_record_tabs`,
       docs/extension-points.md). Same loader, same `ctx.components` as the Settings pages;
       data-extension-state lets the sideways-scroll guard wait until the tab is drawn. -->
  <div
    class="flex h-full min-h-0 min-w-0 flex-1 flex-col"
    :data-extension-record-tab="tab.key"
    :data-extension-state="state"
  >
    <div
      v-if="state === 'loading'"
      class="flex flex-1 items-center justify-center"
    >
      <LoadingIndicator class="size-6" />
    </div>
    <div
      v-else-if="state === 'error'"
      class="flex flex-1 flex-col items-center justify-center gap-3 p-8 text-center"
    >
      <Icon icon="triangle-alert" class="size-6 text-ink-amber-3" />
      <p class="max-w-md break-words text-p-base text-ink-gray-7">
        {{ errorMessage }}
      </p>
      <Button
        :label="__('Try again')"
        iconLeft="lucide-refresh-cw"
        @click="load"
      />
    </div>
    <div
      v-show="state === 'ready'"
      ref="target"
      class="min-h-0 min-w-0 flex-1"
    />
  </div>
</template>

<script setup>
import Icon from '@/components/Icon.vue'
import { useExtensionPage } from '@/extensions/useExtensionPage'
import { Button, LoadingIndicator } from 'frappe-ui'
import { ref } from 'vue'

const props = defineProps({
  // a tab of readRecordTabs(): { key, label, bundleUrl, cssUrl, contract }
  tab: { type: Object, required: true },
  doctype: { type: String, required: true },
  docname: { type: String, required: true },
})

const target = ref(null)

// The tab shows one record: when the page switches to another record the bundle is mounted anew
const { state, errorMessage, load } = useExtensionPage({
  page: () => props.tab,
  target,
  extras: () => ({
    kind: 'record-tab',
    record: { doctype: props.doctype, name: props.docname },
  }),
  watchKeys: () => `${props.tab.key}|${props.doctype}|${props.docname}`,
  messages: {
    what: 'record tab',
    contractError: __(
      'This tab was built for a newer version of the CRM. Update the CRM or the extension.',
    ),
    loadError: __('This tab could not be loaded.'),
  },
})
</script>
