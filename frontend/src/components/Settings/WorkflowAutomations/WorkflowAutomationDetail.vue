<template>
  <SettingsLayoutBase>
    <template #title>
      <div class="flex min-w-0 flex-1 items-start gap-2">
        <Button
          class="-ml-2 shrink-0"
          variant="ghost"
          icon="lucide-chevron-left"
          :aria-label="__('Back to automations')"
          @click="$emit('back')"
        />
        <div class="flex min-w-0 flex-col gap-1">
          <!-- min-h-7 matches the back button, so top-aligning centres them on each other. -->
          <div
            class="flex min-h-7 min-w-0 flex-wrap items-center gap-x-2 gap-y-1"
          >
            <h2 class="min-w-0 break-words text-2xl-semibold md:truncate">
              {{ doc.title || __('Automation') }}
            </h2>
            <Badge
              class="shrink-0"
              :label="doc.enabled ? __('Enabled') : __('Draft')"
              :theme="doc.enabled ? 'green' : 'amber'"
              variant="subtle"
            />
            <Badge
              v-if="doc.disabled_reason"
              :label="doc.disabled_reason"
              theme="red"
              variant="subtle"
            />
          </div>
        </div>
      </div>
    </template>
    <template #header-actions>
      <Button
        :label="__('Edit')"
        variant="solid"
        icon-left="lucide-pencil"
        @click="$emit('edit')"
      />
    </template>
    <template #content>
      <div v-if="loading" class="mt-12 flex justify-center">
        <LoadingIndicator class="w-4" />
      </div>
      <div v-else class="flex h-full min-h-[480px] min-w-0 flex-col gap-4">
        <TabButtons v-model="tab" :options="tabOptions" class="self-start" />
        <WorkflowOutline
          v-if="tab === 'overview'"
          :trigger="outline.trigger"
          :items="outline.items"
        />
        <div
          v-else
          class="min-h-[480px] flex-1 overflow-hidden rounded-4 border border-outline-gray-2"
        >
          <WorkflowFlow :nodes="nodes" :edges="edges" readonly />
        </div>
      </div>
    </template>
  </SettingsLayoutBase>
</template>

<script setup>
import SettingsLayoutBase from '@/components/Layouts/SettingsLayoutBase.vue'
import WorkflowFlow from './WorkflowFlow.vue'
import WorkflowOutline from './WorkflowOutline.vue'
import { loadFlowCapabilities } from './workflowCapabilities'
import { workflowEdges, workflowNodes, workflowOutline } from './workflowGraph'
import { toTree } from './workflowSteps'
import {
  Badge,
  Button,
  LoadingIndicator,
  TabButtons,
  call,
  toast,
} from 'frappe-ui'
import { computed, reactive, ref, watch } from 'vue'

const props = defineProps({
  automationName: { type: String, required: true },
})

defineEmits(['edit', 'back'])

const loading = ref(false)
const doc = reactive({})
// The overview answers "what does this do" at a glance, so the page opens on it.
const tab = ref('overview')
const tabOptions = [
  { label: __('Overview'), value: 'overview', iconLeft: 'lucide-list-ordered' },
  { label: __('Canvas'), value: 'canvas', iconLeft: 'lucide-workflow' },
]

const tree = computed(() => toTree(doc.actions || []))
const graphDoc = computed(() => ({ ...doc, actions: tree.value }))
const nodes = computed(() => workflowNodes(graphDoc.value))
const edges = computed(() => workflowEdges(tree.value))
const outline = computed(() => workflowOutline(graphDoc.value))

watch(() => props.automationName, load, { immediate: true })

async function load() {
  loading.value = true
  tab.value = 'overview'
  try {
    Object.assign(
      doc,
      await call('frappe.client.get', {
        doctype: 'Automation Flow',
        name: props.automationName,
      }),
    )
    // Cards and the overview read action, event and field names from the registry; without
    // it they show readable stand-ins for the technical ids, so a failed load just leaves those.
    loadFlowCapabilities(graphDoc.value).catch(() =>
      toast.warning(
        __(
          'The action definitions could not be loaded, so steps show readable stand-ins for their names.',
        ),
      ),
    )
  } finally {
    loading.value = false
  }
}
</script>
