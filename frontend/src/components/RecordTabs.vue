<template>
  <div class="flex flex-col">
    <div
      ref="barRef"
      role="tablist"
      class="relative flex min-h-[45px] shrink-0 items-center gap-[22px] border-b"
      :class="compact ? 'px-3' : 'px-5'"
    >
      <!-- every tab is rendered so its width can be measured; one that does not fit sits invisible
           and out of the flow (it is in the "..." menu instead) -->
      <button
        v-for="(tab, index) in shownTabs"
        :key="tab.value"
        ref="tabRefs"
        type="button"
        role="tab"
        :aria-selected="tab.value === modelValue"
        :tabindex="visibleSet.has(index) ? 0 : -1"
        :aria-hidden="visibleSet.has(index) ? undefined : true"
        class="inline-flex h-[45px] shrink-0 select-none items-center gap-2 whitespace-nowrap px-1 text-base leading-tighter outline-none focus-visible:focus-ring"
        :class="[
          tab.value === modelValue
            ? 'text-ink-gray-8 after:absolute after:inset-x-0 after:bottom-0 after:h-px after:bg-[var(--outline-gray-8)]'
            : 'text-ink-gray-5 hover:text-ink-gray-8',
          visibleSet.has(index)
            ? 'relative'
            : 'pointer-events-none invisible absolute left-0 top-0',
        ]"
        @click="emit('update:modelValue', tab.value)"
      >
        <Icon
          v-if="tab.iconLeft"
          :icon="tab.iconLeft"
          class="size-4 shrink-0"
        />
        <span>{{ tab.label }}</span>
      </button>
      <Dropdown
        v-if="overflowOptions.length"
        :options="overflowOptions"
        align="end"
      >
        <Button
          ref="moreRef"
          variant="ghost"
          icon="lucide-more-horizontal"
          :tooltip="__('More tabs')"
          :aria-label="__('More tabs')"
        />
      </Dropdown>
    </div>
    <div
      role="tabpanel"
      class="flex min-h-0 grow flex-col overflow-auto"
      :class="panelClass"
    >
      <slot
        v-if="activeTab"
        :key="activeTab.value"
        name="tab-panel"
        :tab="activeTab"
      />
    </div>
  </div>
</template>

<script setup>
// The tab bar of the Lead / Deal pages. Tabs that do not fit the width go to a "..." menu
// (the selected one always stays in the bar), so no tab is ever cut off or hidden behind a scroll bar.
// Same props as the frappe-ui Tabs it replaces: `tabs` ({ value, label, iconLeft, condition }), v-model,
// the `tab-panel` slot.
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { Button, Dropdown } from 'frappe-ui'
import { useResizeObserver } from '@vueuse/core'
import Icon from '@/components/Icon.vue'
import { planTabOverflow } from '@/utils/tabOverflow'

const props = defineProps({
  tabs: { type: Array, default: () => [] },
  modelValue: { type: String, default: '' },
  // phone layout: narrower side padding
  compact: { type: Boolean, default: false },
  panelClass: { type: [String, Array, Object], default: '' },
})
const emit = defineEmits(['update:modelValue'])

const GAP = 22
const MORE_BUTTON_WIDTH = 28

const barRef = ref(null)
const tabRefs = ref([])
const plan = ref({ visible: null, overflow: [] })

const shownTabs = computed(() =>
  (props.tabs || []).filter((tab) => !tab.condition || tab.condition()),
)
const activeTab = computed(
  () =>
    shownTabs.value.find((tab) => tab.value === props.modelValue) ||
    shownTabs.value[0],
)
const visibleSet = computed(
  () => new Set(plan.value.visible ?? shownTabs.value.map((_, index) => index)),
)
const overflowOptions = computed(() =>
  plan.value.overflow
    .map((index) => shownTabs.value[index])
    .filter(Boolean)
    .map((tab) => ({
      label: tab.label,
      icon: tab.iconLeft,
      onClick: () => emit('update:modelValue', tab.value),
    })),
)

function measure() {
  const bar = barRef.value
  if (!bar) return
  const style = getComputedStyle(bar)
  const available =
    bar.clientWidth -
    parseFloat(style.paddingLeft || '0') -
    parseFloat(style.paddingRight || '0')
  // an absolutely placed (hidden) tab keeps its natural width, so the widths stay stable
  const widths = tabRefs.value.map((el) => el?.offsetWidth || 0)
  if (widths.length !== shownTabs.value.length || widths.some((w) => !w)) return
  const activeIndex = shownTabs.value.findIndex(
    (tab) => tab.value === props.modelValue,
  )
  const next = planTabOverflow(widths, {
    available,
    gap: GAP,
    moreWidth: MORE_BUTTON_WIDTH,
    activeIndex,
  })
  if (
    next.visible.join() !== (plan.value.visible || []).join() ||
    next.overflow.join() !== plan.value.overflow.join()
  ) {
    plan.value = next
  }
}

useResizeObserver(barRef, () => measure())
watch(
  () => [
    shownTabs.value.map((tab) => tab.value + tab.label).join('|'),
    props.modelValue,
  ],
  () => nextTick(measure),
  { flush: 'post' },
)
onMounted(() => {
  measure()
  // web fonts change the widths after the first paint
  document.fonts?.ready?.then(measure)
})
</script>
