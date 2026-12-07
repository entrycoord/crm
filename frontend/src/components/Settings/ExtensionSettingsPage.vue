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
import { extensionHost } from '@/extensions/hostInstance'
import {
  ExtensionContractError,
  loadExtensionPage,
} from '@/extensions/bundleLoader'
import { Button, LoadingIndicator } from 'frappe-ui'
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'

const props = defineProps({
  // a page of readSettingsPages(): { key, label, bundleUrl, cssUrl, contract }
  page: { type: Object, required: true },
})

const state = ref('loading') // loading | ready | error
const errorMessage = ref('')
const target = ref(null)

let mounted = null // { registered, ctx } while the page is shown
let generation = 0 // a newer load() or unmount invalidates a load still in flight

function teardown() {
  if (!mounted) return
  const { registered, ctx } = mounted
  mounted = null
  try {
    registered.unmount(target.value, ctx)
  } catch (error) {
    console.warn(`CRM settings page "${props.page.key}": unmount failed`, error)
  }
  ctx.release()
  if (target.value) target.value.replaceChildren()
}

async function load() {
  const token = ++generation
  teardown()
  state.value = 'loading'
  try {
    const registered = await loadExtensionPage(props.page)
    if (token !== generation) return
    const host = extensionHost()
    if (!host) throw new Error('The extension host is not installed')
    const ctx = host.context(props.page.key)
    mounted = { registered, ctx }
    // v-show keeps the element in the DOM, so the page can measure itself while it mounts
    await registered.mount(target.value, ctx)
    if (token !== generation) return teardown()
    state.value = 'ready'
  } catch (error) {
    if (token !== generation) return
    console.error(`CRM settings page "${props.page.key}":`, error)
    teardown()
    errorMessage.value =
      error instanceof ExtensionContractError
        ? __(
            'This settings page was built for a newer version of the CRM. Update the CRM or the extension.',
          )
        : __('This settings page could not be loaded.')
    state.value = 'error'
  }
}

onMounted(load)
watch(() => props.page.key, load)
onBeforeUnmount(() => {
  generation++
  teardown()
})
</script>
