<template>
  <LayoutHeader>
    <header
      class="relative flex h-10.5 items-center justify-between gap-2 py-2.5 pl-2"
    >
      <Breadcrumbs :items="breadcrumbs.slice(-1)">
        <template #prefix="{ item }">
          <Icon v-if="item.icon" :icon="item.icon" class="mr-2 h-4" />
        </template>
      </Breadcrumbs>
      <div class="shrink-0">
        <Dropdown
          v-if="doc"
          :options="
            statusOptions(
              'lead',
              document.statuses?.length
                ? document.statuses
                : document._statuses,
              triggerStatusChange,
            )
          "
        >
          <template #default="{ open }">
            <Button
              v-if="doc.status"
              :label="statusLabel(doc.status)"
              :iconRight="open ? 'lucide-chevron-up' : 'lucide-chevron-down'"
            >
              <template #prefix>
                <IndicatorIcon :class="getLeadStatus(doc.status).color" />
              </template>
            </Button>
          </template>
        </Dropdown>
      </div>
    </header>
  </LayoutHeader>
  <div
    v-if="doc.name"
    class="flex min-h-12 flex-wrap items-center justify-between gap-2 border-b px-3 py-2.5"
  >
    <!-- flex-wrap: on a narrow phone the long conversion button moves to its own line instead of being pushed against (or past) the screen edge -->
    <AssignTo v-model="assignees.data" doctype="CRM Lead" :docname="leadId" />
    <div class="flex items-center gap-2">
      <CustomActions v-if="headerActions.length" :actions="headerActions" />
      <EnrichFromWebsite
        icon-only
        doctype="CRM Lead"
        :docname="leadId"
        :website="doc.website"
        @done="onEnriched"
      />
      <CopyLeadButton :lead="leadId" />
    </div>
    <Tooltip
      :disabled="!isLeadConversionDisabled"
      :text="conversionBlock"
    >
      <div class="ml-auto inline-flex">
        <Button
          iconLeft="lucide-arrow-right-left"
          :label="__('Convert to Deal')"
          variant="solid"
          :disabled="isLeadConversionDisabled"
          @click="showConvertToDealModal = true"
        />
      </div>
    </Tooltip>
  </div>
  <div v-if="doc.name" class="flex h-full overflow-hidden">
    <RecordTabs
      v-model="activeTab"
      :tabs="tabs"
      class="flex flex-1 flex-col overflow-auto"
      :compact="true"
    >
      <template #tab-panel="{ tab }">
        <div v-if="tab.name == 'Details'">
          <SLASection
            v-if="doc.sla_status"
            v-model="doc"
            @updateField="updateField"
          />
          <div
            v-if="sections.data"
            class="flex flex-1 flex-col justify-between overflow-hidden"
          >
            <SidePanelLayout
              :sections="sidePanelSections"
              doctype="CRM Lead"
              :docname="leadId"
              @reload="sections.reload"
              @beforeFieldChange="beforeStatusChange"
              @afterFieldChange="reloadAssignees"
            />
          </div>
        </div>
        <Activities
          v-else
          v-model:reload="reload"
          v-model:activeTab="activeTab"
          doctype="CRM Lead"
          :docname="leadId"
          :tabs="tabs"
          @beforeSave="beforeStatusChange"
          @afterSave="reloadAssignees"
        />
      </template>
    </RecordTabs>
  </div>
  <ErrorPage
    v-else-if="errorTitle"
    :errorTitle="errorTitle"
    :errorMessage="errorMessage"
  />
  <ConvertToDealModal
    v-if="showConvertToDealModal"
    v-model="showConvertToDealModal"
    :lead="doc"
  />
  <DeleteLinkedDocModal
    v-if="showDeleteLinkedDocModal"
    v-model="showDeleteLinkedDocModal"
    :doctype="'CRM Lead'"
    :docname="leadId"
    :title="doc.lead_name"
    name="Leads"
  />
  <LostReasonModal
    v-if="showLostReasonModal"
    v-model="showLostReasonModal"
    doctype="CRM Lead"
    :document="document"
  />
</template>
<script setup>
import { statusFilterLabel } from '@/components/ConditionsFilter/statusFilter'
import DeleteLinkedDocModal from '@/components/DeleteLinkedDocModal.vue'
import ErrorPage from '@/components/ErrorPage.vue'
import Icon from '@/components/Icon.vue'
import DetailsIcon from '@/components/Icons/DetailsIcon.vue'
import ActivityIcon from '@/components/Icons/ActivityIcon.vue'
import EmailIcon from '@/components/Icons/EmailIcon.vue'
import CommentIcon from '@/components/Icons/CommentIcon.vue'
import PhoneIcon from '@/components/Icons/PhoneIcon.vue'
import TaskIcon from '@/components/Icons/TaskIcon.vue'
import NoteIcon from '@/components/Icons/NoteIcon.vue'
import AttachmentIcon from '@/components/Icons/AttachmentIcon.vue'
import WhatsAppIcon from '@/components/Icons/WhatsAppIcon.vue'
import IndicatorIcon from '@/components/Icons/IndicatorIcon.vue'
import LostReasonModal from '@/components/Modals/LostReasonModal.vue'
import LayoutHeader from '@/components/LayoutHeader.vue'
import Activities from '@/components/Activities/Activities.vue'
import AssignTo from '@/components/AssignTo.vue'
import SidePanelLayout from '@/components/SidePanelLayout.vue'
import SLASection from '@/components/SLASection.vue'
import CustomActions from '@/components/CustomActions.vue'
import EnrichFromWebsite from '@/components/EnrichFromWebsite.vue'
import { recordErrorTexts } from '@/utils/recordError'
import RecordTabs from '@/components/RecordTabs.vue'
import { setupCustomizations } from '@/utils'
import { recordTitle } from '@/utils/recordTitle'
import { getView } from '@/utils/view'
import { visibleSidePanelSections } from '@/utils/lostReasonSection.js'
import { getSettings } from '@/stores/settings'
import { globalStore } from '@/stores/global'
import { statusesStore } from '@/stores/statuses'
import { getMeta } from '@/stores/meta'
import { useDocument } from '@/data/document'
import { useLeadConversionBlock } from '@/composables/leadConversion'
import { isMobileView } from '@/composables/settings'
import { whatsappEnabled } from '@/composables/whatsapp'
import { canViewLeadQuotations } from '@/composables/erpnext'
import { useActiveTabManager } from '@/composables/useActiveTabManager'
import { withExtensionTabs } from '@/composables/useRecordTabs'
import { useVisitedRecords } from '@/composables/useVisitedRecords'
import {
  createResource,
  Dropdown,
  Tooltip,
  Breadcrumbs,
  call,
  usePageMeta,
} from 'frappe-ui'
import { ref, computed, watch, onMounted } from 'vue'
import { useRouter, useRoute } from 'vue-router'
import ConvertToDealModal from '@/components/Modals/ConvertToDealModal.vue'
import CopyLeadButton from '@/components/CopyLeadButton.vue'
import FileTextIcon from '@/components/Icons/FileTextIcon.vue'

const { brand } = getSettings()
const { $dialog, $socket } = globalStore()
const { statusOptions, getLeadStatus } = statusesStore()
const { doctypeMeta } = getMeta('CRM Lead')

const route = useRoute()
const router = useRouter()

const props = defineProps({
  leadId: { type: String, required: true },
})

const errorTitle = ref('')
const errorMessage = ref('')
const showDeleteLinkedDocModal = ref(false)

const {
  triggerOnChange,
  triggerOnRender,
  assignees,
  document,
  scripts,
  error,
} = useDocument('CRM Lead', props.leadId)

const doc = computed(() => document.doc || {})

// the actions of the page's scripts, as one list: one "..." menu, one limit of visible buttons
const headerActions = computed(() => [
  ...(document._actions || []),
  ...(document.actions || []),
])
const conversionBlock = useLeadConversionBlock(
  props.leadId,
  () => doc.value.status && getLeadStatus(doc.value.status)?.type === 'Lost',
)
const isLeadConversionDisabled = computed(() => !!conversionBlock.value)

const { markVisited } = useVisitedRecords('CRM Lead')

onMounted(async () => {
  if (document.doc) await triggerOnRender()
  markVisited(props.leadId)
})

watch(error, (err) => {
  if (err) {
    const texts = recordErrorTexts(err, __)
    errorTitle.value = texts.title
    errorMessage.value = texts.message
  } else {
    errorTitle.value = ''
    errorMessage.value = ''
  }
})

watch(
  () => document.doc,
  async (_doc) => {
    if (scripts.data?.length) {
      let s = await setupCustomizations(scripts.data, {
        doc: _doc,
        $dialog,
        $socket,
        router,
        updateField,
        deleteDoc: deleteLead,
        call,
      })
      document._actions = s.actions || []
      document._statuses = s.statuses || []
    }
  },
  { once: true },
)

const reload = ref(false)

const breadcrumbs = computed(() => {
  let items = [{ label: __('Leads'), route: { name: 'Leads' } }]

  if (route.query.view || route.query.viewType) {
    let view = getView(route.query.view, route.query.viewType, 'CRM Lead')
    if (view) {
      items.push({
        label: __(view.label),
        icon: view.icon,
        route: {
          name: 'Leads',
          params: { viewType: route.query.viewType },
          query: { view: route.query.view },
        },
      })
    }
  }

  items.push({
    label: title.value,
    route: {
      name: 'Lead',
      params: { leadId: props.leadId },
      query: route.query,
    },
  })
  return items
})

const title = computed(() =>
  recordTitle(
    doc.value,
    'CRM Lead',
    doctypeMeta.value?.title_field,
    props.leadId,
  ),
)

usePageMeta(() => {
  return {
    title: title.value,
    icon: brand.favicon,
  }
})

const tabs = computed(() => {
  let tabOptions = [
    {
      name: 'Details',
      value: 'details',
      label: __('Details'),
      iconLeft: DetailsIcon,
      condition: () => isMobileView.value,
    },
    {
      name: 'Activity',
      value: 'activity',
      label: __('Activity'),
      iconLeft: ActivityIcon,
    },
    {
      name: 'Emails',
      value: 'emails',
      label: __('Emails'),
      iconLeft: EmailIcon,
    },
    {
      name: 'Comments',
      value: 'comments',
      label: __('Comments'),
      iconLeft: CommentIcon,
    },
    {
      name: 'Data',
      value: 'data',
      label: __('Data'),
      iconLeft: DetailsIcon,
    },
    {
      name: 'Calls',
      value: 'calls',
      label: __('Calls'),
      iconLeft: PhoneIcon,
    },
    {
      name: 'Tasks',
      value: 'tasks',
      label: __('Tasks'),
      iconLeft: TaskIcon,
    },
    {
      name: 'Notes',
      value: 'notes',
      label: __('Notes'),
      iconLeft: NoteIcon,
    },
    {
      name: 'Attachments',
      value: 'attachments',
      label: __('Attachments'),
      iconLeft: AttachmentIcon,
    },
    {
      name: 'WhatsApp',
      value: 'whatsapp',
      label: __('WhatsApp'),
      iconLeft: WhatsAppIcon,
      condition: () => whatsappEnabled.value,
    },
    {
      name: 'Quotations',
      value: 'quotations',
      label: __('Quotations'),
      iconLeft: FileTextIcon,
      condition: () => canViewLeadQuotations.value,
    },
  ]
  // same loader as the desktop page: tabs of other apps (hook `crm_record_tabs`) show on phones too
  return withExtensionTabs(
    tabOptions.filter((tab) => (tab.condition ? tab.condition() : true)),
    'CRM Lead',
  )
})

const { activeTab } = useActiveTabManager(tabs, 'lastLeadTab')

const sections = createResource({
  url: 'crm.fcrm.doctype.crm_fields_layout.crm_fields_layout.get_sidepanel_sections',
  cache: ['sidePanelSections', 'CRM Lead'],
  params: { doctype: 'CRM Lead' },
  auto: true,
})

const isLostRecord = computed(
  () => doc.value.status && getLeadStatus(doc.value.status)?.type === 'Lost',
)
const sidePanelSections = computed(() =>
  visibleSidePanelSections(sections.data, isLostRecord.value),
)

function updateField(name, value) {
  value = Array.isArray(name) ? '' : value
  let oldValues = Array.isArray(name) ? {} : doc.value[name]

  if (Array.isArray(name)) {
    name.forEach((field) => (doc.value[field] = value))
  } else {
    doc.value[name] = value
  }

  document.save.submit(null, {
    onSuccess: () => (reload.value = true),
    onError: () => {
      if (Array.isArray(name)) {
        name.forEach((field) => (doc.value[field] = oldValues[field]))
      } else {
        doc.value[name] = oldValues
      }
    },
  })
}

function deleteLead() {
  showDeleteLinkedDocModal.value = true
}

// Convert to Deal
const showConvertToDealModal = ref(false)

function statusLabel(status) {
  return statusFilterLabel('CRM Lead Status', status, __)
}

async function triggerStatusChange(value) {
  await triggerOnChange('status', value)
  setLostReason()
}

const showLostReasonModal = ref(false)

function setLostReason() {
  if (
    getLeadStatus(doc.value.status).type !== 'Lost' ||
    (doc.value.lost_reason && doc.value.lost_reason !== 'Other') ||
    (doc.value.lost_reason === 'Other' && doc.value.lost_notes)
  ) {
    document.save.submit()
    return
  }

  showLostReasonModal.value = true
}

function beforeStatusChange(data) {
  if (
    Object.hasOwn(data ?? {}, 'status') &&
    getLeadStatus(data.status).type == 'Lost'
  ) {
    setLostReason()
  } else {
    document.save.submit(null, {
      onSuccess: () => reloadAssignees(data),
    })
  }
}
function onEnriched() {
  document.reload?.()
  sections.reload?.()
}

function reloadAssignees(data) {
  if (Object.hasOwn(data ?? {}, 'lead_owner')) {
    assignees.reload()
  }
}
</script>
