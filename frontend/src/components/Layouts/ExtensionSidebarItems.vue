<template>
  <!-- Menu items of other apps (crm_sidebar_items, docs/extension-points.md 9). -->
  <SidebarItem
    v-for="item in items"
    :id="`sidebar-item-${item.key}`"
    :key="item.key"
    :label="item.label"
    :title="item.tooltip"
    @click="onClick(item.key)"
  >
    <template #prefix>
      <Icon :icon="item.icon" class="size-4 text-ink-gray-7" />
    </template>
  </SidebarItem>
</template>

<script setup>
import Icon from '@/components/Icon.vue'
import { SidebarItem } from 'frappe-ui'
import { closeMobileSidebar } from '@/composables/settings'

const props = defineProps({
  mobile: { type: Boolean, default: false },
})

// validated by the server (crm/utils/sidebar_items.py)
const items = window.extensions?.sidebar_items || []

// The item only says that it was chosen: the app's own script (crm_head_scripts) reacts.
function onClick(key) {
  const tell = () =>
    window.dispatchEvent(
      new CustomEvent('crm:sidebar-item', { detail: { key } }),
    )
  if (props.mobile) closeMobileSidebar(tell)
  else tell()
}
</script>
