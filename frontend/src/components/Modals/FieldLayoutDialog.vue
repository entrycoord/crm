<template>
  <Dialog :open="show" :size="view.size" bare @update:open="onOpenChange">
    <template #default>
      <div class="bg-surface-elevation-2 px-4 pb-6 pt-5 sm:px-6">
        <div class="mb-5 flex items-center justify-between">
          <div>
            <h3 class="text-3xl-semibold leading-6 text-ink-gray-9">
              {{ __(view.title) }}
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
import {
  changedFields,
  mayClose,
  notifyFieldChanges,
  snapshot,
} from '@/utils/formDialogHooks'
import { getMeta } from '@/stores/meta'
import { Dialog, ErrorMessage, createResource } from 'frappe-ui'
import { ref, reactive, computed, watch, onMounted } from 'vue'

// The options of formDialog (documented in utils/renderFieldLayoutDialog.js and in
// .pi/feats/form-scripting/ui-actions-contract.md)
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
  onOpen: { type: Function, default: null },
  onChange: { type: Function, default: null },
  confirmClose: { type: Function, default: null },
  submitLabel: { type: String, default: 'Submit' },
  cancelLabel: { type: String, default: null },
  actionsLayout: { type: String, default: 'row' },
})

const emit = defineEmits(['resolve'])

const show = ref(true)
const error = ref('')
const loading = ref(false)
let resolved = false

// What a script changed after the dialog opened (`dialog.update(...)`) wins over the options it
// was opened with; the typed values stay.
const overrides = reactive({})
const view = computed(() => ({ ...props, ...overrides }))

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
  const { tabs: tabsOption, fields: fieldsOption } = view.value
  let tabs = tabsOption || (fieldsOption ? wrapFieldsInTab(fieldsOption) : null)
  if (!tabs) tabs = fetchedTabs.value
  if (!tabs) return null
  return applyRequiredFlags(tabs, view.value.required)
})

function allFieldsOf(tabs) {
  const allFields = []
  for (const tab of tabs || []) {
    for (const sec of tab.sections || []) {
      for (const col of sec.columns || []) {
        for (const f of col.fields || []) allFields.push(f)
      }
    }
  }
  return allFields
}

// ── Validation ──

function validate() {
  error.value = ''
  const allFields = allFieldsOf(resolvedTabs.value)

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

// ── The handle a script gets (option `onOpen`, `dialog` in action handlers and hooks) ──

function closeWith(result) {
  show.value = false
  submit(result !== undefined ? result : { ...localDoc })
}

// Values set by the script are not user changes: the snapshot moves with them, so `onChange`
// does not fire for them (a script that sets a value in `onChange` cannot loop).
let lastSeen = snapshot(localDoc)

// what `dialog.update(patch)` may change; anything else in the patch is ignored
const UPDATABLE = [
  'title',
  'fields',
  'tabs',
  'actions',
  'actionsLayout',
  'submitLabel',
  'cancelLabel',
]

const dialog = {
  getData: () => ({ ...localDoc }),
  setValues(values) {
    Object.assign(localDoc, values)
    lastSeen = snapshot(localDoc)
  },
  setError(message) {
    error.value = message ? String(message) : ''
  },
  update(patch) {
    for (const key of UPDATABLE) {
      if (patch && key in patch) overrides[key] = patch[key]
    }
  },
  close: closeWith,
}

onMounted(() => {
  try {
    props.onOpen?.(dialog)
  } catch (e) {
    console.warn('formDialog: onOpen() failed', e)
  }
})

// ── Change callbacks (dialog `onChange` and the `onChange` of a field) ──

watch(
  () => snapshot(localDoc),
  (next) => {
    const previous = lastSeen
    lastSeen = next
    const names = changedFields(previous, next)
    if (!names.length) return
    const fields = allFieldsOf(resolvedTabs.value)
    notifyFieldChanges({
      names,
      previous,
      next,
      fieldOf: (fieldname) => fields.find((f) => f.fieldname === fieldname),
      onChange: props.onChange,
      dialog,
    })
  },
)

// ── Close handlers: X, Escape, a click outside and the Cancel button ask `confirmClose` first ──

let asking = false

async function requestClose() {
  if (asking || resolved) return
  asking = true
  try {
    if (!(await mayClose(props.confirmClose, localDoc, dialog))) return
  } finally {
    asking = false
  }
  show.value = false
  cancel()
}

function onOpenChange(open) {
  if (!open) requestClose()
}

function handleCancel() {
  requestClose()
}

// ── Actions ──

const actionLoadingMap = reactive({})

const resolvedActions = computed(() => {
  const { actions, submitLabel, cancelLabel } = view.value
  // Custom actions — full control, onSubmit ignored
  if (actions) {
    return actions.map((action, idx) => ({
      // reads localDoc, so a `disabled(data)` function follows what the user types
      ...normalizeDialogAction(action, idx, localDoc),
      loading: actionLoadingMap[idx] || false,
      onClick: async () => {
        if (action.onClick) {
          actionLoadingMap[idx] = true
          try {
            await action.onClick({
              data: { ...localDoc },
              close: closeWith,
              validate,
              dialog,
            })
          } finally {
            actionLoadingMap[idx] = false
          }
        } else {
          // Action without onClick — default: validate + close
          if (!validate()) return
          closeWith({ ...localDoc })
        }
      },
    }))
  }

  // Default buttons — Submit (always) + Cancel (if cancelLabel provided)
  const buttons = [
    {
      ...normalizeDialogAction({ label: submitLabel, variant: 'solid' }, 0),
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

  if (cancelLabel) {
    buttons.push({
      ...normalizeDialogAction({ label: cancelLabel, align: 'left' }, 1),
      loading: false,
      onClick: requestClose,
    })
  }

  return buttons
})

const actionRows = computed(() =>
  layoutDialogActions(
    resolvedActions.value,
    resolveActionsLayout(view.value.actionsLayout),
  ),
)
</script>
