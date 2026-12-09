<template>
  <div class="flex min-w-0 items-center">
    <router-link
      :to="{ name: routeName }"
      class="min-w-0 truncate px-0.5 py-1 text-lg-medium focus:outline-none focus-visible:ring-2 focus-visible:ring-outline-gray-3"
      :class="[
        viewControls && viewControls.viewsDropdownOptions
          ? 'text-ink-gray-5 hover:text-ink-gray-7'
          : 'text-ink-gray-7',
      ]"
    >
      {{ __(routeName) }}
    </router-link>
    <span
      v-if="viewControls && viewControls.viewsDropdownOptions"
      class="mx-0.5 shrink-0 text-base text-ink-gray-4"
      aria-hidden="true"
    >
      /
    </span>
    <Dropdown
      v-if="viewControls && viewControls.viewsDropdownOptions"
      :options="viewControls.viewsDropdownOptions"
    >
      <template #default="{ open }">
        <Button
          variant="ghost"
          class="!min-w-0 !shrink text-lg-medium text-nowrap"
          :label="isMobileView ? undefined : viewLabel"
          :aria-label="viewLabel"
          :iconRight="open ? 'lucide-chevron-up' : 'lucide-chevron-down'"
        >
          <template #prefix>
            <Icon :icon="viewControls.currentView?.icon" class="h-4" />
          </template>
        </Button>
      </template>
      <template #item-suffix="{ item, close, selected }">
        <div v-if="item.name" class="flex flex-row-reverse gap-2 items-center">
          <Dropdown
            side="right"
            :offset="15"
            :options="viewControls.viewActions(item, close)"
          >
            <template #default>
              <Button
                variant="ghost"
                class="view-action-btn !size-5 opacity-0"
                icon="lucide-more-horizontal"
                @click.stop
              />
            </template>
          </Dropdown>
          <span
            v-if="selected"
            class="lucide-check size-4 text-ink-gray-7"
            aria-hidden="true"
          />
          <span v-if="item.isDefault" class="text-sm text-ink-gray-5">
            {{ __('Default') }}
          </span>
        </div>
      </template>
    </Dropdown>
  </div>
</template>
<script setup>
import Icon from '@/components/Icon.vue'
import { isMobileView } from '@/composables/settings'
import { Dropdown } from 'frappe-ui'
import { computed } from 'vue'

defineProps({
  routeName: { type: String, required: true },
})

const viewControls = defineModel({ type: Object, default: () => ({}) })

const viewLabel = computed(() => {
  const view = viewControls.value?.currentView
  return view?.is_standard &&
    ['List', 'Kanban', 'Group By'].includes(view.label)
    ? __(view.label)
    : view?.label
})
</script>

<style scoped>
/* frappe-ui's Menu rewrite dropped the `group` class from item rows, so
   reveal the view actions on row hover/highlight instead of `group-hover`. */
[data-slot='item']:hover .view-action-btn,
[data-slot='item'][data-highlighted] .view-action-btn {
  opacity: 1;
}
</style>
