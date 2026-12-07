<template>
  <div class="flex h-full flex-col">
    <div
      v-if="quotations.loading && !quotations.fetched"
      class="flex flex-1 flex-col items-center justify-center gap-3 text-2xl-medium text-ink-gray-4"
    >
      <LoadingIndicator class="h-6 w-6" />
      <span>{{ __('Loading...') }}</span>
    </div>
    <div
      v-else-if="problem"
      class="m-3 flex items-start gap-2 rounded-lg border border-outline-amber-2 bg-surface-amber-1 p-3 text-p-sm text-ink-amber-3 sm:mx-10"
      role="alert"
    >
      <LucideTriangleAlert class="mt-0.5 h-4 w-4 shrink-0" />
      <span class="min-w-0">{{ problem }}</span>
    </div>
    <EmptyState
      v-else-if="!rows.length"
      name="Quotations"
      :title="__('No quotations yet')"
      :description="emptyDescription"
      icon="file-text"
      top="30%"
    />
    <div v-else class="flex flex-col px-3 pb-3 sm:px-10 sm:pb-5">
      <div v-for="(quotation, i) in rows" :key="quotation.name">
        <a
          :href="quotation.url"
          target="_blank"
          rel="noopener noreferrer"
          class="group -mx-3 flex cursor-pointer items-center gap-4 rounded-4 px-3 py-3 duration-300 ease-in-out hover:bg-surface-gray-1"
        >
          <div class="flex min-w-0 flex-1 flex-col gap-2 truncate text-base">
            <div class="flex items-center gap-2">
              <span class="truncate font-medium text-ink-gray-9">
                {{ quotation.name }}
              </span>
              <Badge
                :label="quotation.status ? __(quotation.status) : quotation.status"
                :theme="statusTheme(quotation.status)"
                variant="subtle"
                size="sm"
              />
              <Tooltip
                v-if="quotation.accepted"
                :text="__('The quotation the customer accepted')"
              >
                <Badge
                  :label="__('Accepted')"
                  theme="green"
                  variant="subtle"
                  size="sm"
                >
                  <template #prefix>
                    <LucideBadgeCheck class="h-3 w-3" />
                  </template>
                </Badge>
              </Tooltip>
              <Badge
                v-if="quotation.crm_variant"
                v-truncate-tip
                :label="quotation.crm_variant"
                theme="blue"
                variant="outline"
                size="sm"
                class="min-w-0 max-w-40 truncate"
              >
                <template #prefix>
                  <LucideTag class="h-3 w-3 shrink-0" />
                </template>
              </Badge>
              <Tooltip
                v-if="quotation.from_lead"
                :text="__('Made on the lead this deal came from')"
              >
                <Badge
                  :label="__('From the lead')"
                  theme="gray"
                  variant="outline"
                  size="sm"
                />
              </Tooltip>
              <ArrowUpRightIcon
                class="h-4 w-4 shrink-0 text-ink-gray-4 opacity-0 duration-200 group-hover:opacity-100"
              />
            </div>
            <div class="flex items-center gap-2 text-ink-gray-6">
              <span class="tabular-nums text-ink-gray-8">
                {{
                  formatCurrency(quotation.grand_total, '', quotation.currency)
                }}
              </span>
              <span class="text-ink-gray-4">·</span>
              <span>{{ dateLabel(quotation) }}</span>
              <template v-if="quotation.amended_from">
                <span class="text-ink-gray-4">·</span>
                <span class="min-w-0 truncate">
                  {{ __('Revision of {0}', [quotation.amended_from]) }}
                </span>
              </template>
            </div>
          </div>
        </a>
        <div
          v-if="i < rows.length - 1"
          class="h-px border-t border-outline-elevation-2"
        />
      </div>
    </div>
  </div>
</template>

<script setup>
import EmptyState from '@/components/ListViews/EmptyState.vue'
import ArrowUpRightIcon from '@/components/Icons/ArrowUpRightIcon.vue'
import LoadingIndicator from '@/components/Icons/LoadingIndicator.vue'
import { formatDate } from '@/utils'
import { formatCurrency } from '@/utils/numberFormat.js'
import { globalStore } from '@/stores/global'
import { quotationGates } from '@/composables/erpnext'
import { Badge, Tooltip, createResource } from 'frappe-ui'
import { computed, onBeforeUnmount, onMounted } from 'vue'
import LucideBadgeCheck from '~icons/lucide/badge-check'
import LucideTag from '~icons/lucide/tag'
import LucideTriangleAlert from '~icons/lucide/triangle-alert'

const { $socket } = globalStore()

// The quotations of a Lead or of a Deal (a Deal also lists those of its lead while quotations belong to leads)
const props = defineProps({
  doctype: { type: String, default: 'CRM Deal' },
  docname: { type: String, required: true },
})

const quotations = createResource({
  url: 'crm.fcrm.doctype.erpnext_crm_settings.erpnext_crm_settings.get_record_quotations',
  params: { doctype: props.doctype, name: props.docname },
  auto: true,
})

const rows = computed(() => quotations.data || [])

const gate = computed(() => quotationGates.value[props.doctype] || {})

// A half-set-up integration is said out loud instead of leaving an empty tab
const problem = computed(() =>
  gate.value.problem
    ? __(
        'Quotations on leads are not set up: the CRM Lead field of the quotation is missing. Save the ERPNext settings again to repair it.',
      )
    : '',
)

const emptyDescription = computed(() => {
  if (props.doctype === 'CRM Lead')
    return __('Create a quotation from this lead to see it here.')
  if (!gate.value.create)
    return __('The quotations made on the lead of this deal appear here.')
  return __('Create a quotation from this deal to see it here.')
})

// live-refresh when a quotation of this lead/deal is created/updated/deleted (same-site)
function onQuotationUpdate(data) {
  const key = props.doctype === 'CRM Lead' ? 'crm_lead' : 'crm_deal'
  if (data?.[key] === props.docname) quotations.reload()
}
onMounted(() => $socket.on('crm_quotation_update', onQuotationUpdate))
onBeforeUnmount(() => $socket.off('crm_quotation_update', onQuotationUpdate))

// ERPNext Quotation statuses → frappe-ui Badge themes
const STATUS_THEME = {
  Draft: 'gray',
  Open: 'amber',
  Ordered: 'green',
  Lost: 'red',
  Expired: 'gray',
  Cancelled: 'red',
}
function statusTheme(status) {
  return STATUS_THEME[status] || 'gray'
}

function dateLabel(quotation) {
  if (quotation.valid_till) {
    return __('Valid till {0}', [formatDate(quotation.valid_till, '', true)])
  }
  return formatDate(quotation.transaction_date, '', true)
}
</script>
