<template>
  <SettingsLayoutBase
    :title="__('Statuses')"
    :description="
      __(
        'The statuses of leads and deals: their order, color and type. The order is the order of the kanban columns.',
      )
    "
  >
    <template #header-actions>
      <div class="flex items-center gap-1">
        <Button
          v-if="can.write"
          variant="ghost"
          icon="lucide-refresh-cw"
          :loading="repairing"
          :tooltip="
            __(
              'Repair the kanban boards: add missing status columns, remove columns of deleted statuses',
            )
          "
          :aria-label="__('Repair kanban boards')"
          @click="repairBoards"
        />
        <Button
          v-if="can.create"
          variant="solid"
          iconLeft="lucide-plus"
          :label="__('Add status')"
          @click="showCreate = true"
        />
      </div>
    </template>

    <template #header-bottom>
      <TabButtons
        v-model="active"
        :options="tabOptions"
        :fluid="isPhone"
        class="self-start max-w-full"
      />
    </template>

    <template #content>
      <div class="flex min-w-0 flex-col gap-3" data-statuses-page>
        <div
          v-if="data && !can.write"
          class="flex min-w-0 items-start gap-2 rounded-5 border border-outline-gray-2 bg-surface-gray-1 p-3 text-p-sm text-ink-gray-7"
        >
          <LucideLock class="mt-0.5 size-4 shrink-0" />
          <span class="break-words">
            {{
              __(
                'Only managers can change the statuses. You can see them here.',
              )
            }}
          </span>
        </div>

        <div
          v-if="problem"
          class="flex min-w-0 items-start gap-2 rounded-5 border border-outline-amber-2 bg-surface-amber-1 p-3 text-p-sm text-ink-gray-8"
        >
          <LucideTriangleAlert class="mt-0.5 size-4 shrink-0" />
          <span class="break-words">
            {{
              __(
                'The first status is where every new record starts. It should not be of type Won or Lost.',
              )
            }}
          </span>
        </div>

        <div
          v-if="error"
          class="flex min-w-0 items-center gap-2 text-p-sm text-ink-red-4"
        >
          <span class="min-w-0 flex-1 break-words">{{ error }}</span>
          <Button
            variant="subtle"
            size="sm"
            iconLeft="lucide-refresh-cw"
            :label="__('Try again')"
            @click="load"
          />
        </div>

        <div v-if="!data && loading" class="mt-12 flex justify-center">
          <LoadingIndicator class="w-4" />
        </div>

        <template v-if="data">
          <Draggable
            v-if="can.write"
            v-model="list"
            item-key="name"
            handle=".status-drag-handle"
            class="flex min-w-0 flex-col gap-1.5"
            :animation="150"
            :delay="isTouch ? 200 : 0"
            @end="onDragEnd"
          >
            <template #item="{ element }">
              <StatusRow v-bind="rowProps(element)" v-on="rowEvents(element)" />
            </template>
          </Draggable>
          <div v-else class="flex min-w-0 flex-col gap-1.5">
            <StatusRow
              v-for="status in list"
              :key="status.name"
              v-bind="rowProps(status)"
            />
          </div>
          <p v-if="!list.length" class="text-p-base text-ink-gray-6">
            {{ __('There are no statuses yet.') }}
          </p>
        </template>
      </div>

      <StatusFormDialog
        v-if="data"
        v-model="showCreate"
        :colors="data.colors"
        :types="data.types"
        :has-probability="data.has_probability"
        :save="createStatus"
      />
      <StatusRenameDialog
        v-model="showRename"
        :status="selected"
        :save="renameStatus"
      />
      <StatusMergeDialog
        v-model="showMerge"
        :status="selected"
        :doctype="doctype"
        :load-preview-for="loadPreview"
        :merge="mergeStatus"
      />
      <StatusDeleteDialog
        v-model="showDelete"
        :status="selected"
        :doctype="doctype"
        :load-preview-for="loadPreview"
        :remove="deleteStatus"
      />
    </template>
  </SettingsLayoutBase>
</template>

<script setup>
import LucideLock from '~icons/lucide/lock'
import LucideTriangleAlert from '~icons/lucide/triangle-alert'
import SettingsLayoutBase from '@/components/Layouts/SettingsLayoutBase.vue'
import StatusDeleteDialog from './StatusDeleteDialog.vue'
import StatusFormDialog from './StatusFormDialog.vue'
import StatusMergeDialog from './StatusMergeDialog.vue'
import StatusRenameDialog from './StatusRenameDialog.vue'
import StatusRow from './StatusRow.vue'
import { useStatusSettings } from '@/composables/useStatusSettings'
import { getSocket } from '@/socket'
import { STATUSES_UPDATED_EVENT } from '@/stores/statuses'
import { isTouchScreenDevice } from '@/utils'
import {
  orderedNames,
  sameOrder,
  serverMessage,
  startingStatusProblem,
} from '@/utils/statusSettings'
import { Button, LoadingIndicator, TabButtons, toast } from 'frappe-ui'
import { useMediaQuery } from '@vueuse/core'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import Draggable from 'vuedraggable'

const TABS = [
  { value: 'CRM Lead Status', iconLeft: 'lucide-user-search' },
  { value: 'CRM Deal Status', iconLeft: 'lucide-handshake' },
]
// the two tabs share the phone width instead of the second one running off the page
const isPhone = useMediaQuery('(max-width: 767px)')
// the full labels do not fit two tabs side by side on a phone; there the document names are enough
const tabOptions = computed(() => [
  { ...TABS[0], label: isPhone.value ? __('Leads') : __('Lead statuses') },
  { ...TABS[1], label: isPhone.value ? __('Deals') : __('Deal statuses') },
])

const isTouch = isTouchScreenDevice()
const active = ref(TABS[0].value)
const doctype = computed(() => active.value)

// one state per tab: the last list of a tab stays while it is read again
const states = {}
function stateFor(name) {
  states[name] ??= useStatusSettings(name)
  return states[name]
}
const state = computed(() => stateFor(doctype.value))
const data = computed(() => state.value.data.value)
const loading = computed(() => state.value.loading.value)
const error = computed(() => state.value.error.value)

const can = computed(() => data.value?.can || {})
const list = ref([])
watch(
  data,
  (value) => {
    list.value = value ? value.statuses.map((status) => ({ ...status })) : []
  },
  { immediate: true },
)
// a tab is read again whenever it is shown: usage counts and the list may have changed
// elsewhere (the last list stays on screen meanwhile)
watch(doctype, () => state.value.load(), { immediate: true })

const problem = computed(() => startingStatusProblem(list.value))

// another manager changed a list while this page is open: read the shown tab again (not while
// a dialog is open or a change is being made, so nothing moves under the user's hands)
let reloadTimer = null
function onStatusesUpdated(event) {
  if (event?.doctype && event.doctype !== doctype.value) return
  if (
    showCreate.value ||
    showRename.value ||
    showMerge.value ||
    showDelete.value
  )
    return
  clearTimeout(reloadTimer)
  reloadTimer = setTimeout(() => state.value.load(), 600)
}
onMounted(() => getSocket()?.on(STATUSES_UPDATED_EVENT, onStatusesUpdated))
onBeforeUnmount(() => {
  clearTimeout(reloadTimer)
  getSocket()?.off(STATUSES_UPDATED_EVENT, onStatusesUpdated)
})

const selected = ref(null)
const showCreate = ref(false)
const showRename = ref(false)
const showMerge = ref(false)
const showDelete = ref(false)
const repairing = ref(false)

function load() {
  return state.value.load()
}

function rowProps(status) {
  return {
    status,
    statuses: list.value,
    doctype: doctype.value,
    colors: data.value?.colors || [],
    types: data.value?.types || [],
    hasProbability: Boolean(data.value?.has_probability),
    isDefault: list.value[0]?.name === status.name,
    can: can.value,
  }
}

function rowEvents(status) {
  return {
    update: (values) => updateStatus(status, values),
    rename: () => open(status, showRename),
    merge: () => open(status, showMerge),
    delete: () => open(status, showDelete),
  }
}

function open(status, flag) {
  selected.value = status
  flag.value = true
}

// a failed call is shown and the list reloaded by the composable: the row snaps back
async function guard(run, fallback, success) {
  try {
    const result = await run()
    if (success) toast.success(success)
    return result
  } catch (e) {
    toast.error(serverMessage(e, fallback))
    return null
  }
}

function updateStatus(status, values) {
  return guard(
    () => state.value.update(status.name, values),
    __('The status could not be saved.'),
  )
}

async function onDragEnd() {
  const names = orderedNames(list.value)
  if (sameOrder(names, orderedNames(data.value?.statuses))) return
  const result = await guard(
    () => state.value.reorder(names),
    __('The order could not be saved.'),
  )
  if (result) toast.success(__('The order was saved.'))
}

// the dialogs show their own errors: these functions only do the call (and may throw)
const createStatus = (values) => state.value.create(values)
const renameStatus = (name, newName) => state.value.rename(name, newName)
const loadPreview = (name, target) => state.value.preview(name, target)
const deleteStatus = (name) => state.value.remove(name)

async function mergeStatus(name, target, expectedCount) {
  const result = await state.value.merge(name, target, expectedCount)
  toast.success(
    __('{0} reference(s) moved to {1}.', [
      result?.records ?? expectedCount,
      target,
    ]),
  )
  return result
}

async function repairBoards() {
  repairing.value = true
  const result = await guard(
    () => state.value.reconcile(),
    __('The kanban boards could not be repaired.'),
  )
  repairing.value = false
  if (!result) return
  if (result.skipped?.length) {
    toast.warning(
      __('Some boards could not be read and were left as they are: {0}', [
        result.skipped.join(', '),
      ]),
    )
  } else {
    toast.success(__('{0} kanban board(s) updated.', [result.updated]))
  }
}
</script>
