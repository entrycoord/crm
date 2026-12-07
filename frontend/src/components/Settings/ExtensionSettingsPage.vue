<template>
  <!-- Host of one Settings page that another app contributes (see src/extensions/README.md).
       data-extension-state lets the sideways-scroll guard wait until the page is drawn. -->
  <div
    class="flex h-full min-w-0 flex-col"
    :data-extension-page="page.key"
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
  // a page of readSettingsPages(): { key, label, bundleUrl, cssUrl, contract }
  page: { type: Object, required: true },
})

const target = ref(null)

const { state, errorMessage, load } = useExtensionPage({
  page: () => props.page,
  target,
  messages: {
    what: 'settings page',
    contractError: __(
      'This settings page was built for a newer version of the CRM. Update the CRM or the extension.',
    ),
    loadError: __('This settings page could not be loaded.'),
  },
})
</script>
