<template>
  <Dialog v-model:open="show" :size="size" bare>
    <template #default>
      <div class="bg-surface-elevation-2 px-4 pb-6 pt-5 sm:px-6">
        <div class="mb-5 flex items-center justify-between">
          <div>
            <h3 class="text-3xl-semibold leading-6 text-ink-gray-9">
              {{ __(title) }}
            </h3>
          </div>
          <div class="flex items-center gap-1">
            <Button
              variant="ghost"
              class="w-7"
              icon="lucide-x"
              :tooltip="__('Close')"
              @click="handleCancel"
            />
          </div>
        </div>
        <div v-if="resolvedTabs">
          <FieldLayout
            :tabs="resolvedTabs"
            :data="localDoc"
            :doctype="doctype || ''"
            :context="fieldLayoutContext"
          />
          <ErrorMessage class="mt-2" :message="error" />
        </div>
        <div v-else-if="loading" class="py-8 text-center text-ink-gray-5">
          {{ __('Loading...') }}
        </div>
      </div>
      <div class="px-4 pb-7 pt-4 sm:px-6">
        <div v-if="actionRows.layout === 'column'" class="space-y-2">
          <FormDialogActionButton
            v-for="action in actionRows.right"
            :key="action.index"
            :class="action.iconOnly ? '' : 'w-full'"
            :action="action"
          />
        </div>
        <!-- one row that wraps instead of scrolling: secondary / danger actions left, main action right -->
        <div v-else class="flex flex-wrap items-center gap-2">
          <div
            v-if="actionRows.left.length"
            class="flex min-w-0 flex-wrap items-center gap-2"
          >
            <FormDialogActionButton
              v-for="action in actionRows.left"
              :key="action.index"
              :action="action"
            />
          </div>
          <div
            class="ml-auto flex min-w-0 flex-wrap items-center justify-end gap-2"
          >
            <FormDialogActionButton
              v-for="action in actionRows.right"
              :key="action.index"
              :action="action"
            />
          </div>
        </div>
      </div>
    </template>
  </Dialog>
</template>

<script setup>
import FieldLayout from '@/components/FieldLayout/FieldLayout.vue'
import FormDialogActionButton from '@/components/Modals/FormDialogActionButton.vue'
import { findMissingMandatory } from '@/utils/fieldTransforms'
import {
  layoutDialogActions,
  normalizeDialogAction,
  resolveActionsLayout,
} from '@/utils/formDialogActions'
import { getMeta } from '@/stores/meta'
import { Dialog, ErrorMessage, createResource } from 'frappe-ui'
import { ref, reactive, computed, watch } from 'vue'

const props = defineProps({
  title: { type: String, default: 'Dialog' },
  doctype: { type: String, default: '' },
  tabs: { type: Array, default: null },
  fields: { type: Array, default: null },
  fieldnames: { type: Array, default: null },
  defaults: { type: Object, default: () => ({}) },
  required: { type: Array, default: () => [] },
  size: { type: String, default: 'xl' },
  actions: { type: Array, default: null },
  onSubmit: { type: Function, default: null },
  onCancel: { type: Function, default: null },
  submitLabel: { type: String, default: 'Submit' },
  cancelLabel: { type: String, default: null },
  actionsLayout: { type: String, default: 'row' },
})

const emit = defineEmits(['resolve'])

const show = ref(true)
const error = ref('')
const loading = ref(false)
let resolved = false

function submit(result) {
  if (resolved) return
  resolved = true
  emit('resolve', result)
}

function cancel() {
  if (resolved) return
  resolved = true
  props.onCancel?.()
  emit('resolve', null)
}

const localDoc = reactive({ ...props.defaults })

const fieldLayoutContext = reactive({
  fieldPropertyOverrides: {},
  fieldHtmlMap: {},
})

// ── Layout resolution ──
// Priority: tabs > fields > doctype+fieldnames > doctype (Quick Entry)

function wrapFieldsInTab(fields) {
  return [
    {
      name: '_tab',
      label: '',
      sections: [
        {
          name: '_section',
          label: '',
          columns: [{ name: '_column', fields }],
        },
      ],
    },
  ]
}

function applyRequiredFlags(tabs, requiredFieldnames) {
  if (!requiredFieldnames || requiredFieldnames.length === 0) return tabs
  const reqSet = new Set(requiredFieldnames)
  return tabs.map((tab) => ({
    ...tab,
    sections: (tab.sections || []).map((section) => ({
      ...section,
      columns: (section.columns || []).map((column) => ({
        ...column,
        fields: (column.fields || []).map((field) =>
          reqSet.has(field.fieldname) ? { ...field, reqd: 1 } : field,
        ),
      })),
    })),
  }))
}

const fetchedTabs = ref(null)

if (props.tabs || props.fields) {
  // Static layout — nothing to fetch
} else if (props.doctype && props.fieldnames) {
  loading.value = true
  const { doctypeMeta } = getMeta(props.doctype)
  watch(
    doctypeMeta,
    (meta) => {
      if (!meta) return
      const fields = props.fieldnames
        .map((fn) => {
          const f = meta.fields.find((field) => field.fieldname === fn)
          return f ? { ...f } : null
        })
        .filter(Boolean)
      fetchedTabs.value = wrapFieldsInTab(fields)
      loading.value = false
    },
    { immediate: true },
  )
} else if (props.doctype) {
  loading.value = true
  createResource({
    url: 'crm.fcrm.doctype.crm_fields_layout.crm_fields_layout.get_fields_layout',
    params: { doctype: props.doctype, type: 'Quick Entry' },
    auto: true,
    onSuccess: (data) => {
      fetchedTabs.value = data
      loading.value = false
    },
    onError: () => {
      loading.value = false
      error.value = __('Failed to load fields layout')
    },
  })
}

const resolvedTabs = computed(() => {
  let tabs = props.tabs || (props.fields ? wrapFieldsInTab(props.fields) : null)
  if (!tabs) tabs = fetchedTabs.value
  if (!tabs) return null
  return applyRequiredFlags(tabs, props.required)
})

// ── Validation ──

function validate() {
  error.value = ''
  const allFields = []
  for (const tab of resolvedTabs.value || []) {
    for (const sec of tab.sections || []) {
      for (const col of sec.columns || []) {
        for (const f of col.fields || []) allFields.push(f)
      }
    }
  }

  let doctypesMeta = {}
  if (props.doctype) {
    doctypesMeta = getMeta(props.doctype)?.doctypesMeta || {}
  }

  const missing = findMissingMandatory(allFields, localDoc, {
    propertyOverrides: fieldLayoutContext.fieldPropertyOverrides,
    doctypesMeta,
  })
  if (missing.length > 0) {
    error.value = __('Mandatory fields required: {0}', [missing.join(', ')])
    return false
  }
  return true
}

// ── Close handlers ──

function handleCancel() {
  show.value = false
  cancel()
}

// Catches overlay click / escape key close
watch(show, (val) => {
  if (!val) cancel()
})

// ── Actions ──

const actionLoadingMap = reactive({})

const resolvedActions = computed(() => {
  // Custom actions — full control, onSubmit ignored
  if (props.actions) {
    return props.actions.map((action, idx) => ({
      ...normalizeDialogAction(action, idx),
      loading: actionLoadingMap[idx] || false,
      onClick: async () => {
        if (action.onClick) {
          actionLoadingMap[idx] = true
          try {
            await action.onClick({
              data: { ...localDoc },
              close: (result) => {
                show.value = false
                submit(result !== undefined ? result : { ...localDoc })
              },
              validate,
            })
          } finally {
            actionLoadingMap[idx] = false
          }
        } else {
          // Action without onClick — default: validate + close
          if (!validate()) return
          show.value = false
          submit({ ...localDoc })
        }
      },
    }))
  }

  // Default buttons — Submit (always) + Cancel (if cancelLabel provided)
  const buttons = [
    {
      ...normalizeDialogAction(
        { label: props.submitLabel, variant: 'solid' },
        0,
      ),
      loading: actionLoadingMap[0] || false,
      onClick: async () => {
        if (!validate()) return
        const data = { ...localDoc }
        if (props.onSubmit) {
          actionLoadingMap[0] = true
          try {
            await props.onSubmit(data)
          } catch (e) {
            error.value = e.message || __('An error occurred')
            return // stay open
          } finally {
            actionLoadingMap[0] = false
          }
        }
        show.value = false
        submit(data)
      },
    },
  ]

  if (props.cancelLabel) {
    buttons.push({
      ...normalizeDialogAction({ label: props.cancelLabel, align: 'left' }, 1),
      loading: false,
      onClick: () => {
        show.value = false
        cancel()
      },
    })
  }

  return buttons
})

const actionRows = computed(() =>
  layoutDialogActions(
    resolvedActions.value,
    resolveActionsLayout(props.actionsLayout),
  ),
)
</script>
