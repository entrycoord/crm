<template>
  <div class="flex min-w-0 flex-col gap-3" data-flow-outline>
    <div
      v-if="trigger"
      class="flex min-w-0 items-start gap-3 rounded-4 border border-outline-gray-2 bg-surface-elevation-2 p-3"
    >
      <component
        :is="trigger.icon"
        class="mt-0.5 size-4 shrink-0"
        :class="trigger.tone"
      />
      <div class="min-w-0 flex-1">
        <div class="flex flex-wrap items-center gap-2">
          <span class="break-words text-base-medium text-ink-gray-9">
            {{ trigger.label }}
          </span>
          <Badge :label="trigger.kicker" theme="gray" variant="subtle" />
        </div>
        <ul v-if="trigger.lines?.length" class="mt-0.5 space-y-0.5">
          <li
            v-for="(line, index) in triggerLines"
            :key="index"
            class="break-words text-sm text-ink-gray-6"
          >
            {{ line }}
          </li>
        </ul>
      </div>
    </div>
    <p
      v-if="trigger && !items.length"
      class="text-sm text-ink-gray-5"
      data-flow-outline-empty
    >
      {{ __('This flow has no steps yet') }}
    </p>
    <ol class="flex min-w-0 flex-col gap-3">
      <li v-for="item in items" :key="item.id" class="min-w-0">
        <div class="flex min-w-0 items-start gap-3">
          <span
            class="mt-0.5 inline-flex h-6 min-w-6 shrink-0 items-center justify-center rounded-full bg-surface-gray-2 px-1.5 text-xs-semibold tabular-nums text-ink-gray-7"
          >
            {{ item.number }}
          </span>
          <div class="min-w-0 flex-1">
            <div class="flex flex-wrap items-center gap-x-2 gap-y-1">
              <component
                :is="iconFor(item).icon"
                class="size-4 shrink-0"
                :class="iconFor(item).tone"
              />
              <Tooltip
                :text="item.full"
                :disabled="!item.full || item.full === item.title"
              >
                <span class="break-words text-base-medium text-ink-gray-9">
                  {{ item.title }}
                </span>
              </Tooltip>
              <Badge
                :label="stepKicker(item.step)"
                theme="gray"
                variant="subtle"
              />
              <Tooltip v-if="item.notice" :text="item.notice">
                <WarningIcon class="size-4 shrink-0 text-ink-amber-5" />
              </Tooltip>
            </div>
            <ul v-if="item.lines.length" class="mt-0.5 space-y-0.5">
              <li
                v-for="(line, index) in item.lines"
                :key="index"
                class="break-words text-sm text-ink-gray-6"
              >
                {{ line }}
              </li>
            </ul>
            <div
              v-if="item.stepKey"
              class="mt-0.5 break-all font-mono text-xs text-ink-gray-5"
            >
              {{ item.stepKey }}
            </div>
          </div>
        </div>
        <div
          v-if="item.arms.length"
          class="ml-3 mt-2 flex min-w-0 flex-col gap-2 border-l border-outline-gray-2 pl-4"
        >
          <div v-for="arm in item.arms" :key="arm.name" class="min-w-0">
            <div class="mb-1 text-xs-semibold text-ink-gray-5">
              {{ arm.label }}
            </div>
            <WorkflowOutline :items="arm.items" />
          </div>
        </div>
      </li>
    </ol>
  </div>
</template>

<script setup>
import WarningIcon from '~icons/lucide/triangle-alert'
import { stepIcon } from './workflowIcons'
import { stepKicker } from './workflowGraph'
import { Badge, Tooltip } from 'frappe-ui'
import { computed } from 'vue'

/**
 * The flow as a numbered list in plain words: the trigger first, then every step with its
 * summary, nested under the arm it belongs to. `items` come from `outlineItems`.
 */
const props = defineProps({
  items: { type: Array, default: () => [] },
  trigger: { type: Object, default: null },
})

const triggerLines = computed(() => props.trigger?.lines || [])

function iconFor(item) {
  return stepIcon(item.step)
}
</script>
