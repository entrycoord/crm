<template>
  <VueFlow
    :id="flowId"
    ref="flowRoot"
    :nodes="flowNodes"
    :edges="edges"
    class="workflow-flow"
    :fit-view-options="fitViewOptions"
    :min-zoom="MIN_ZOOM"
    :nodes-draggable="!readonly"
    :nodes-connectable="false"
    :elements-selectable="!readonly"
    :pan-on-drag="true"
    @nodes-initialized="() => refitFlow()"
    @node-drag-stop="rememberPosition"
    @node-click="selectNode($event.node.id)"
    @pane-click="selectNode('trigger')"
  >
    <Background color="var(--surface-gray-4)" :gap="20" :size="3" />
    <Panel position="bottom-center">
      <div
        class="flex items-center gap-0.5 rounded-[10px] border border-outline-gray-2 bg-surface-gray-1 p-1 shadow-md"
      >
        <template v-if="!readonly">
          <Button
            icon="lucide-undo-2"
            variant="ghost"
            :disabled="!canUndo"
            :aria-label="__('Undo')"
            @click="$emit('undo')"
          />
          <Button
            icon="lucide-redo-2"
            variant="ghost"
            :disabled="!canRedo"
            :aria-label="__('Redo')"
            @click="$emit('redo')"
          />
          <span
            class="mx-1 h-5 w-px border-l border-outline-gray-2"
            aria-hidden="true"
          />
        </template>
        <Button
          icon="lucide-minus"
          variant="ghost"
          :aria-label="__('Zoom out')"
          @click="zoomOut({ duration: 150 })"
        />
        <span
          class="min-w-11 text-center text-xs font-medium tabular-nums text-ink-gray-7"
        >
          {{ zoomPercent }}
        </span>
        <Button
          icon="lucide-plus"
          variant="ghost"
          :aria-label="__('Zoom in')"
          @click="zoomIn({ duration: 150 })"
        />
        <span
          class="mx-1 h-5 w-px border-l border-outline-gray-2"
          aria-hidden="true"
        />
        <Button
          icon="lucide-maximize"
          variant="ghost"
          :aria-label="__('Fit entire flow')"
          @click="fitEntireFlow"
        />
        <Button
          v-if="canDelete"
          icon="lucide-trash-2"
          variant="ghost"
          class="text-ink-red-5"
          :aria-label="
            selectedId === 'trigger' ? __('Remove trigger') : __('Remove step')
          "
          @click.stop="$emit('request-remove')"
        />
      </div>
    </Panel>
    <template #node-automation="{ id, data }">
      <div class="relative">
        <div class="flex items-center">
          <div class="relative w-[236px] shrink-0">
            <Handle
              v-if="!data.isTrigger"
              id="input"
              class="workflow-port"
              type="target"
              :position="Position.Left"
            />
            <Combobox
              :options="triggerGroups"
              :disabled="!picksTrigger(data)"
              trigger="button"
              :placeholder="__('Search triggers')"
              @update:model-value="$emit('pick-trigger', $event)"
            >
              <template #item-prefix="{ item }">
                <WorkflowComboboxIcon :item="item" />
              </template>
              <template #item-label="{ item }">
                <WorkflowComboboxOption :item="item" />
              </template>
              <template #trigger>
                <div
                  class="workflow-node relative flex h-[128px] w-[236px] flex-col overflow-hidden rounded-[10px] border bg-surface-base shadow-sm transition-all"
                  :class="[
                    nodeClasses(id, data),
                    { 'opacity-40': data.dimmed || isFaded(id, data) },
                  ]"
                  :tabindex="readonly ? -1 : 0"
                  :role="readonly ? undefined : 'button'"
                  :aria-label="`${data.kicker}: ${data.label}`"
                  @click.stop="selectNode(id)"
                  @keydown.enter="selectNode(id)"
                  @keydown.space.prevent="selectNode(id)"
                >
                  <div
                    class="flex h-10 shrink-0 items-center gap-1.5 border-b border-outline-gray-3 px-2"
                  >
                    <component
                      :is="data.icon"
                      v-if="!data.empty"
                      class="workflow-node-icon size-4 shrink-0"
                      :class="data.tone"
                    />
                    <div
                      class="line-clamp-2 min-w-0 flex-1 break-words text-[13px] font-medium leading-4 text-ink-gray-9"
                      :class="{ 'text-center': data.empty }"
                      :title="data.label"
                    >
                      {{ data.label }}
                    </div>
                    <Badge
                      v-if="data.forced"
                      :label="__('Forced')"
                      theme="amber"
                      variant="subtle"
                    />
                    <Spinner
                      v-if="data.status === 'running'"
                      size="sm"
                      class="shrink-0 text-ink-gray-7"
                    />
                    <component
                      :is="RUN_ICONS[data.status]"
                      v-else-if="RUN_ICONS[data.status]"
                      class="size-4 shrink-0"
                      :class="RUN_COLORS[data.status]"
                    />
                    <ErrorIcon
                      v-else-if="data.error"
                      class="size-4 shrink-0 text-ink-red-3"
                    />
                    <Tooltip
                      v-else-if="data.incomplete || data.notice"
                      :text="data.incomplete || data.notice"
                    >
                      <IncompleteIcon
                        class="size-4 shrink-0 text-ink-amber-5"
                      />
                    </Tooltip>
                  </div>
                  <Tooltip :disabled="!data.summary" side="bottom">
                    <div
                      class="flex min-h-0 flex-1 flex-col justify-start gap-0.5 px-2 py-1.5 text-xs leading-4 text-ink-gray-7"
                    >
                      <div
                        v-for="(line, index) in data.lines || []"
                        :key="index"
                        class="min-w-0 truncate"
                      >
                        {{ line }}
                      </div>
                    </div>
                    <template #content>
                      <div
                        class="max-w-[320px] whitespace-pre-line break-words text-left"
                      >
                        {{ data.summary }}
                      </div>
                    </template>
                  </Tooltip>
                  <div
                    class="flex h-[22px] shrink-0 items-center justify-between gap-2 border-t border-outline-gray-2 px-2 text-[11px] leading-3"
                  >
                    <div
                      class="min-w-0 flex-1 truncate font-medium text-ink-gray-8"
                      :title="
                        data.stepKey
                          ? __('Step name: {0}', [data.stepKey])
                          : undefined
                      "
                    >
                      {{ data.kicker }}
                    </div>
                  </div>
                </div>
              </template>
            </Combobox>
            <Handle
              v-if="hasOutgoing(id)"
              id="output"
              class="workflow-port"
              type="source"
              :position="Position.Right"
            />
          </div>
          <div
            v-if="showAdd(data)"
            class="workflow-add-control nodrag flex items-center"
            @click.stop
          >
            <span class="h-px w-5 bg-outline-gray-3" />
            <Combobox
              :options="blockGroups"
              trigger="button"
              side="right"
              :placeholder="__('Search blocks')"
              @update:model-value="addBlock(data, null, $event)"
            >
              <template #item-prefix="{ item }">
                <WorkflowComboboxIcon :item="item" />
              </template>
              <template #item-label="{ item }">
                <WorkflowComboboxOption :item="item" />
              </template>
              <template #trigger>
                <Button
                  icon="lucide-plus"
                  variant="ghost"
                  :aria-label="__('Add block')"
                />
              </template>
            </Combobox>
          </div>
        </div>
        <div
          v-if="data.retryArms?.length"
          class="workflow-add-control nodrag absolute left-0 top-[calc(100%+8px)] flex gap-1.5"
          @click.stop
        >
          <Button
            v-for="arm in data.retryArms"
            :key="arm.branch"
            size="sm"
            icon-left="lucide-play"
            @click="$emit('run-branch', arm)"
          >
            {{ __('Run {0}', [arm.label]) }}
          </Button>
        </div>
        <!-- The edge leaves the card at 68px (see .workflow-port); the If button hangs above it, the Else button below, so a label on the edge stays between them. -->
        <div
          v-if="data.arms?.length && !readonly"
          class="workflow-add-control nodrag absolute left-[calc(100%+12px)] top-0 h-full w-[208px]"
          @click.stop
        >
          <Combobox
            v-for="arm in data.arms"
            :key="arm.branch"
            :options="blockGroups"
            trigger="button"
            side="right"
            :placeholder="__('Search blocks')"
            @update:model-value="addBlock(data, arm.branch, $event)"
          >
            <template #item-prefix="{ item }">
              <WorkflowComboboxIcon :item="item" />
            </template>
            <template #item-label="{ item }">
              <WorkflowComboboxOption :item="item" />
            </template>
            <template #trigger>
              <Button
                icon-left="lucide-plus"
                size="sm"
                class="absolute left-0 max-w-[208px]"
                :class="arm.branch === 'Else' ? 'top-[80px]' : 'bottom-[72px]'"
                :title="arm.label"
              >
                <span class="block truncate">{{ arm.label }}</span>
              </Button>
            </template>
          </Combobox>
        </div>
        <div
          v-if="data.canContinue && !readonly"
          class="workflow-add-control nodrag absolute left-[calc(100%+12px)] top-1/2 flex -translate-y-1/2 flex-col gap-1.5"
          @click.stop
        >
          <Combobox
            :options="blockGroups"
            trigger="button"
            side="right"
            :placeholder="__('Search blocks')"
            @update:model-value="addBlock(data, null, $event)"
          >
            <template #item-prefix="{ item }">
              <WorkflowComboboxIcon :item="item" />
            </template>
            <template #item-label="{ item }">
              <WorkflowComboboxOption :item="item" />
            </template>
            <template #trigger>
              <Button icon-left="lucide-plus" size="sm" class="ml-6">
                {{ __('After branches') }}
              </Button>
            </template>
          </Combobox>
        </div>
      </div>
    </template>
  </VueFlow>
</template>

<script setup>
import '@vue-flow/core/dist/style.css'
import '@vue-flow/core/dist/theme-default.css'
import { Background } from '@vue-flow/background'
import { Handle, Panel, Position, VueFlow, useVueFlow } from '@vue-flow/core'
import ErrorIcon from '~icons/lucide/circle-alert'
import IncompleteIcon from '~icons/lucide/triangle-alert'
import FailedIcon from '~icons/lucide/circle-x'
import SkippedIcon from '~icons/lucide/circle-minus'
import SuccessIcon from '~icons/lucide/circle-check'
import WaitingIcon from '~icons/lucide/clock'
import WorkflowComboboxIcon from './WorkflowComboboxIcon.vue'
import WorkflowComboboxOption from './WorkflowComboboxOption.vue'
import { Badge, Button, Combobox, Spinner, Tooltip } from 'frappe-ui'
import { MIN_ZOOM, planInitialViewport } from '@/utils/flowViewport'
import { useDebounceFn, useResizeObserver } from '@vueuse/core'
import { computed, nextTick, ref, useId, watch } from 'vue'

const props = defineProps({
  nodes: { type: Array, default: () => [] },
  edges: { type: Array, default: () => [] },
  blockGroups: { type: Array, default: () => [] },
  triggerGroups: { type: Array, default: () => [] },
  selectedId: { type: String, default: '' },
  dimUnselected: { type: Boolean, default: false },
  canDelete: { type: Boolean, default: false },
  canUndo: { type: Boolean, default: false },
  canRedo: { type: Boolean, default: false },
  readonly: { type: Boolean, default: false },
})

const emit = defineEmits([
  'select',
  'add-step',
  'pick-trigger',
  'request-remove',
  'run-branch',
  'undo',
  'redo',
])

// How a trial run's outcome reads on the node it belongs to.
const RUN_ICONS = {
  Success: SuccessIcon,
  Skipped: SkippedIcon,
  Failed: FailedIcon,
  Waiting: WaitingIcon,
}

const RUN_COLORS = {
  Success: 'text-ink-green-4',
  Skipped: 'text-ink-gray-4',
  Failed: 'text-ink-red-4',
  Waiting: 'text-ink-amber-5',
}
const flowId = useId()
const flowRoot = ref(null)
const EDGE_PADDING = 48
// Card text is 11-13 px at 100 % (10-12 px at 90 %). A flow opens at no less than READABLE_ZOOM (a long one is panned, not shrunk to
// dots); the user can zoom out further (zoom buttons, wheel, "fit entire flow") down to MIN_ZOOM (flowViewport.js).
const READABLE_ZOOM = 0.9
const isBlankFlow = computed(
  () => props.nodes.length === 1 && props.nodes[0]?.data?.empty,
)

// Fit as tight as the flow allows: a short flow can pass 100%, a long one caps there.
const fitViewOptions = computed(() => ({
  padding: 0.08,
  minZoom: READABLE_ZOOM,
  maxZoom: isBlankFlow.value ? 1.1 : props.nodes.length <= 3 ? 1.25 : 1,
  duration: 200,
}))
const { fitView, getNodes, setViewport, viewport, zoomIn, zoomOut } =
  useVueFlow(flowId)

// Positions a user dragged a node to, so the computed layout stops overriding them.
const moved = ref({})

const flowNodes = computed(() =>
  props.nodes.map((node) => ({
    ...node,
    position: moved.value[node.id] || node.position,
  })),
)

const zoomPercent = computed(() => `${Math.round(viewport.value.zoom * 100)}%`)

/** The combobox hands back a value; the step it stands for lives on the option. */
const blocksByValue = computed(
  () =>
    new Map(
      props.blockGroups.flatMap((group) =>
        group.options.map((option) => [option.value, option]),
      ),
    ),
)

watch(
  [
    () => props.nodes.map((node) => node.id).join('|'),
    () => props.nodes[0]?.data?.empty,
  ],
  (current, previous) => {
    const animateLeft = previous?.[1] === true && current[1] === false
    refitFlow(animateLeft)
  },
  { flush: 'post' },
)

/** The inspector slides in and out, so the pane keeps resizing - refit once it
    settles rather than against a mid-animation width. */
const refitAfterResize = useDebounceFn(() => refitFlow(), 80)
useResizeObserver(flowRoot, ([entry]) => {
  if (entry.contentRect.width) refitAfterResize()
})

async function refitFlow(animateLeft = false) {
  await nextTick()
  await nextFrame()
  if (animateLeft) return animateFlowLeft()
  await fitView({ ...fitViewOptions.value, duration: 0 })
  if (props.nodes[0]?.data?.empty) return centerEmptyFlow()
  await alignFlowLeft()
  await nextFrame()
  await keepAddControlsVisible()
}

/** The "fit entire flow" button: the whole flow in view, down to MIN_ZOOM (an overview, not a readable size). */
function fitEntireFlow() {
  return fitView({
    ...fitViewOptions.value,
    minZoom: MIN_ZOOM,
    duration: fitViewOptions.value.duration,
  })
}

function animateFlowLeft() {
  return alignFlowLeft(viewport.value.zoom, fitViewOptions.value.duration)
}

function nextFrame() {
  return new Promise((resolve) => requestAnimationFrame(resolve))
}

// Refitting reads back the result a frame later, so it settles instantly.
function alignFlowLeft(zoom = viewport.value.zoom, duration = 0) {
  const leftmost = Math.min(...flowNodes.value.map((node) => node.position.x))
  return setViewport(
    {
      ...viewport.value,
      zoom,
      x: EDGE_PADDING - leftmost * zoom,
      y: initialViewportY(zoom) ?? viewport.value.y,
    },
    { duration },
  )
}

/** The first view starts at the beginning of the flow (see planInitialViewport). */
function initialViewportY(zoom) {
  const root = flowRoot.value?.$el || flowRoot.value
  const pane = root?.getBoundingClientRect()
  const measured = getNodes.value.filter((node) => node.dimensions?.height)
  if (!pane?.height || !measured.length) return undefined
  return planInitialViewport(
    measured.map((node) => ({
      x: node.computedPosition.x,
      y: node.computedPosition.y,
      width: node.dimensions.width,
      height: node.dimensions.height,
    })),
    { width: pane.width, height: pane.height },
    zoom,
    EDGE_PADDING,
  ).y
}

/** fitView only measures node bounds, so the add controls hanging off the last
 *  node still overflow. Scale down to bring them back rather than panning away
 *  from the left edge. */
function keepAddControlsVisible() {
  const root = flowRoot.value?.$el || flowRoot.value
  const canvas = root?.getBoundingClientRect()
  const controls = root?.querySelectorAll('.workflow-add-control') || []
  if (!canvas || !controls.length) return
  const right = Math.max(
    ...[...controls].map((item) => item.getBoundingClientRect().right),
  )
  const used = right - canvas.left - EDGE_PADDING
  const available = canvas.width - EDGE_PADDING * 2
  if (used <= available || used <= 0) return
  // Controls sit inside the zoomed pane, so widths scale with the zoom exactly.
  const zoom = Math.max(
    viewport.value.zoom * (available / used),
    fitViewOptions.value.minZoom,
  )
  return alignFlowLeft(zoom)
}

function centerEmptyFlow() {
  const root = flowRoot.value?.$el || flowRoot.value
  const canvas = root?.getBoundingClientRect()
  const node = root?.querySelector('.vue-flow__node')?.getBoundingClientRect()
  if (!canvas || !node) return
  const horizontalOffset =
    canvas.left + canvas.width / 2 - node.left - node.width / 2
  const verticalOffset =
    canvas.top + canvas.height * 0.3 - node.top - node.height / 2
  return setViewport(
    {
      ...viewport.value,
      x: viewport.value.x + horizontalOffset,
      y: viewport.value.y + verticalOffset,
    },
    { duration: 0 },
  )
}

function rememberPosition({ node }) {
  moved.value = { ...moved.value, [node.id]: { ...node.position } }
}

function selectNode(id) {
  if (!props.readonly) emit('select', id)
}

/** Until a trigger is chosen the start block is the picker itself, as in the empty state. */
function picksTrigger(data) {
  return Boolean(data.empty) && !props.readonly
}

/** While a block is being inspected the rest of the flow steps back, as a trial run does. */
function isFaded(id, data) {
  if (!props.dimUnselected || data.empty) return false
  return Boolean(props.selectedId) && props.selectedId !== id
}

function isOn(id) {
  return !props.readonly && props.selectedId === id
}

/**
 * One exclusive surface per state - stacking conflicting border utilities would let
 * stylesheet order, not intent, decide which one wins.
 * `nodrag` because dragging swallows the click that opens the picker, and a lone start
 * block has nothing to arrange itself around anyway.
 */
function nodeClasses(id, data) {
  return [picksTrigger(data) ? 'nodrag' : '', nodeSurface(id, data)]
}

function nodeSurface(id, data) {
  if (data.empty) return 'border-dashed border-outline-gray-3 shadow-none'
  if (data.status === 'Failed')
    return 'border-outline-red-2 bg-surface-elevation-2 shadow-sm'
  if (data.status === 'running') return 'border-outline-gray-5 shadow-md'
  if (data.error) return 'border-outline-red-2 bg-surface-elevation-2 shadow-sm'
  if (isOn(id)) return 'border-outline-gray-8 shadow-sm shadow-surface-base'
  if (data.incomplete)
    return 'border-outline-amber-2 shadow-md hover:border-outline-gray-8'
  return 'border-outline-gray-2 shadow-md hover:border-outline-gray-8'
}

/**
 * Only the end of a chain offers an add button. Branching nodes use their dedicated arm and
 * shared-continuation controls instead.
 */
function showAdd(data) {
  if (props.readonly || data.branching || data.empty) return false
  return data.isTrigger ? props.nodes.length === 1 : data.last
}

function hasOutgoing(id) {
  return props.edges.some((edge) => edge.source === id)
}

function addBlock(data, branch, value) {
  const block = blocksByValue.value.get(value)
  if (!block) return
  emit('add-step', { after: data.step || null, branch, values: block.values })
}
</script>

<style>
.workflow-flow {
  height: 100%;
  width: 100%;
  background: var(--surface-base);
}

.workflow-flow .vue-flow__pane {
  cursor: grab;
}

.workflow-flow .vue-flow__pane:active {
  cursor: grabbing;
}

.workflow-flow .vue-flow__node {
  cursor: grab;
}

.workflow-flow .vue-flow__node.dragging {
  cursor: grabbing;
}

.workflow-flow .workflow-node {
  box-shadow: 0 1px 3px 0 rgba(0, 0, 0, 0.16);
}

/* A faint black shadow reads as nothing on the dark canvas. */
[data-theme='dark'] .workflow-flow .workflow-node {
  box-shadow: 0 2px 6px 0 rgba(0, 0, 0, 0.6);
}

.workflow-flow .workflow-node.shadow-none {
  box-shadow: none;
}

.workflow-flow .workflow-node.shadow-md {
  box-shadow: var(--elevation-md);
}

.workflow-flow .workflow-port {
  z-index: 20 !important;
  top: calc(50% + 4px);
  width: 6px !important;
  min-width: 6px !important;
  height: 6px !important;
  min-height: 6px !important;
  border: 0 !important;
  background: var(--ink-gray-5) !important;
  box-shadow: none;
  opacity: 1 !important;
  visibility: visible !important;
}

.workflow-flow .workflow-node-icon {
  stroke-width: 2;
}

.workflow-flow .vue-flow__edge-path {
  stroke: var(--ink-gray-4);
  stroke-width: 1;
}

.workflow-flow .vue-flow__edge-textbg {
  fill: var(--surface-base);
  stroke: var(--outline-gray-2);
  stroke-width: 1px;
}

.workflow-flow .vue-flow__edge-text {
  fill: var(--ink-gray-6);
  font-size: 11px;
  font-weight: 500;
}
</style>
