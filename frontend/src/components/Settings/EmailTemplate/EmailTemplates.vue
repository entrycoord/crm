<template>
  <div class="flex h-full flex-col gap-6 p-4 md:p-6 text-ink-gray-8">
    <!-- Header -->
    <SettingsPageHeader
      :title="__('Email Templates')"
      :description="
        __(
          'Add, edit, and manage email templates for various CRM communications.',
        )
      "
      class="px-2 pt-2"
    >
      <template #actions>
        <Button
          :label="__('New')"
          icon-left="lucide-plus"
          variant="solid"
          @click="emit('updateStep', 'new-template')"
        />
      </template>
    </SettingsPageHeader>

    <!-- loading state -->
    <div
      v-if="templates.loading"
      class="flex mt-28 justify-between w-full h-full"
    >
      <Button
        :loading="templates.loading"
        variant="ghost"
        class="w-full"
        size="2xl"
      />
    </div>

    <!-- Empty State -->
    <EmptyState
      v-else-if="!templates.loading && !templates.data?.length"
      name="Email Templates"
      :description="__('Add one to get started.')"
      :icon="EmailTemplateIcon"
    />

    <!-- Email template list -->
    <div
      v-if="!templates.loading && templates.data?.length"
      class="flex flex-col overflow-hidden"
    >
      <div
        v-if="templates.data?.length > 10"
        class="mb-4 flex flex-col gap-2 px-2 pt-0.5 md:flex-row md:items-center md:justify-between"
      >
        <TextInput
          ref="searchRef"
          v-model="search"
          :placeholder="__('Search Template')"
          class="w-full md:w-1/3"
          :debounce="300"
        >
          <template #prefix>
            <span
              class="lucide-search h-4 w-4 text-ink-gray-6"
              aria-hidden="true"
            />
          </template>
        </TextInput>
        <FormControl
          v-model="currentDoctype"
          type="select"
          :options="[
            { label: __('All'), value: 'All' },
            { label: __('Lead'), value: 'CRM Lead' },
            { label: __('Deal'), value: 'CRM Deal' },
          ]"
        />
      </div>
      <div
        class="hidden items-center py-2 px-4 text-sm text-ink-gray-5 md:flex"
      >
        <div class="w-4/6">{{ __('Template Name') }}</div>
        <div class="w-1/6">{{ __('For') }}</div>
        <div class="w-1/6">{{ __('Enabled') }}</div>
      </div>
      <div class="h-px border-t mx-4 border-outline-elevation-2" />
      <ul class="overflow-y-auto px-2">
        <template v-for="(template, i) in templatesList" :key="template.name">
          <li
            class="flex items-center justify-between p-3 cursor-pointer hover:bg-surface-sidebar rounded-4"
            @click="() => emit('updateStep', 'edit-template', { ...template })"
          >
            <div
              class="flex min-w-0 flex-1 flex-col pr-3 md:w-4/6 md:flex-none md:pr-5"
            >
              <div
                v-truncate-tip
                class="text-p-base-medium text-ink-gray-7 truncate"
              >
                {{ template.name }}
              </div>
              <div v-truncate-tip class="text-p-sm text-ink-gray-5 truncate">
                {{ template.subject }}
              </div>
              <div class="truncate text-p-sm text-ink-gray-6 md:hidden">
                {{ referenceDoctypeLabel(template.reference_doctype) }}
              </div>
            </div>
            <div class="hidden text-base text-ink-gray-6 md:block md:w-1/6">
              {{ referenceDoctypeLabel(template.reference_doctype) }}
            </div>
            <div
              class="flex shrink-0 items-center gap-2 md:w-1/6 md:justify-between md:gap-0"
            >
              <Switch
                v-model="template.enabled"
                size="sm"
                @update:model-value="
                  (val) => toggleEmailTemplate(template, val)
                "
                @click.stop
              />
              <Dropdown
                class=""
                :options="getDropdownOptions(template)"
                align="end"
                :button="{
                  icon: 'lucide-more-horizontal',
                  variant: 'ghost',
                  onblur: (e) => {
                    e.stopPropagation()
                    confirmDelete = false
                  },
                }"
                @click.stop
              />
            </div>
          </li>
          <div
            v-if="templatesList.length !== i + 1"
            class="h-px border-t mx-2 border-outline-elevation-2"
          />
        </template>
        <!-- Load More Button -->
        <div
          v-if="!templates.loading && templates.hasNextPage"
          class="flex justify-center"
        >
          <Button
            class="mt-3.5 p-2"
            :loading="templates.loading"
            :label="__('Load More')"
            icon-left="lucide-refresh-cw"
            @click="() => templates.next()"
          />
        </div>
      </ul>
    </div>
  </div>
</template>
<script setup>
import SettingsPageHeader from '@/components/Settings/SettingsPageHeader.vue'
import EmailTemplateIcon from '@/components/Icons/EmailTemplateIcon.vue'
import EmptyState from '../../ListViews/EmptyState.vue'
import { useBroadcast } from '@/composables/useBroadcast'
import { TextInput, FormControl, Switch, Dropdown, toast } from 'frappe-ui'
import { ref, computed, inject } from 'vue'
import { ConfirmDelete } from '../../../utils'
import { referenceDoctypeLabel } from '@/utils/referenceDoctypeLabel'

const emit = defineEmits(['updateStep'])

const { send } = useBroadcast()

const templates = inject('templates')

const search = ref('')
const currentDoctype = ref('All')
const confirmDelete = ref(false)

const templatesList = computed(() => {
  let list = templates.data || []
  if (search.value) {
    list = list.filter(
      (template) =>
        template.name.toLowerCase().includes(search.value.toLowerCase()) ||
        template.subject.toLowerCase().includes(search.value.toLowerCase()),
    )
  }
  if (currentDoctype.value !== 'All') {
    list = list.filter(
      (template) => template.reference_doctype === currentDoctype.value,
    )
  }
  return list
})

function toggleEmailTemplate(template, enabledVal) {
  templates.setValue.submit(
    {
      name: template.name,
      enabled: enabledVal ? 1 : 0,
    },
    {
      onSuccess: () => {
        toast.success(
          enabledVal
            ? __('Template enabled successfully')
            : __('Template disabled successfully'),
        )
        send('refresh-email-templates')
      },
      onError: (error) => {
        toast.error(error.messages[0] || __('Failed to update template'))
        // Revert the change if there was an error
        template.enabled = !enabledVal
      },
    },
  )
}

function deleteTemplate(template) {
  confirmDelete.value = false
  templates.delete.submit(template.name, {
    onSuccess: () => {
      toast.success(__('Template deleted successfully'))
    },
    onError: (error) => {
      toast.error(error.messages[0] || __('Failed to delete template'))
    },
  })
}

function getDropdownOptions(template) {
  let options = [
    {
      label: __('Duplicate'),
      icon: 'lucide-copy',
      onClick: () => emit('updateStep', 'new-template', { ...template }),
    },
    ...ConfirmDelete({
      onConfirmDelete: () => deleteTemplate(template),
      isConfirmingDelete: confirmDelete,
    }),
  ]

  return options
}
</script>
