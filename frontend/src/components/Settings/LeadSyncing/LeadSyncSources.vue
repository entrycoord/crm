<template>
  <div class="flex min-h-0 flex-1 flex-col gap-6 text-ink-gray-8">
    <!-- Header -->
    <SettingsPageHeader
      :title="__('Lead Sources')"
      :description="
        __(
          'Add, edit, and manage sources for automatic lead syncing to your CRM.',
        )
      "
      class="px-2 pt-2"
    >
      <template #title-suffix>
        <Badge theme="amber" size="sm">{{ __('Beta') }}</Badge>
      </template>
      <template #actions>
        <Button
          :label="__('New')"
          icon-left="lucide-plus"
          variant="solid"
          @click="emit('updateStep', 'new-source')"
        />
      </template>
    </SettingsPageHeader>

    <!-- loading state -->
    <div
      v-if="sources.loading"
      class="flex mt-28 justify-between w-full h-full"
    >
      <Button
        :loading="sources.loading"
        variant="ghost"
        class="w-full"
        size="2xl"
      />
    </div>

    <!-- Empty State -->
    <EmptyState
      v-if="!sources.loading && !sources.data?.length"
      name="Lead Sources"
      :description="__('Add and manage your lead sources here.')"
      icon="refresh-cw"
    />

    <!-- Lead source list -->
    <div
      v-if="!sources.loading && sources.data?.length"
      class="flex min-h-0 flex-1 flex-col overflow-hidden"
    >
      <div
        class="hidden items-center py-2 px-4 text-sm text-ink-gray-5 md:flex"
      >
        <div class="w-4/6">{{ __('Name') }}</div>
        <div class="w-1/6">{{ __('Source') }}</div>
        <div class="w-1/6">{{ __('Enabled') }}</div>
      </div>
      <div class="h-px border-t mx-4 border-outline-elevation-2" />
      <ul class="min-h-0 flex-1 overflow-y-auto px-2">
        <template v-for="(source, i) in sourcesList" :key="source.name">
          <li
            class="flex items-center justify-between p-3 cursor-pointer hover:bg-surface-sidebar rounded-4"
            @click="() => emit('updateStep', 'edit-source', { ...source })"
          >
            <div
              class="flex min-w-0 flex-1 flex-col pr-3 md:w-4/6 md:flex-none md:pr-5"
            >
              <div
                v-truncate-tip
                class="text-p-base-medium text-ink-gray-7 truncate"
              >
                {{ source.name }}
              </div>
              <div class="truncate text-p-sm text-ink-gray-5 md:hidden">
                {{ source.type }}
              </div>
            </div>

            <div class="hidden min-w-0 flex-col pr-5 md:flex md:w-1/6">
              <div
                v-truncate-tip
                class="text-p-base-medium text-ink-gray-7 truncate"
              >
                {{ source.type }}
              </div>
            </div>

            <div
              class="flex shrink-0 items-center gap-2 md:w-1/6 md:justify-between md:gap-0"
            >
              <Switch
                v-model="source.enabled"
                size="sm"
                @update:model-value="toggleLeadSyncSourceEnabled(source)"
                @click.stop
              />
              <Dropdown
                class=""
                :options="getDropdownOptions(source)"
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
            v-if="sourcesList.length !== i + 1"
            class="h-px border-t mx-2 border-outline-elevation-2"
          />
        </template>
        <!-- Load More Button -->
        <div
          v-if="!sources.loading && sources.hasNextPage"
          class="flex justify-center"
        >
          <Button
            class="mt-3.5 p-2"
            :loading="sources.loading"
            :label="__('Load More')"
            icon-left="lucide-refresh-cw"
            @click="() => sources.next()"
          />
        </div>
      </ul>
    </div>
  </div>
</template>
<script setup>
import SettingsPageHeader from '@/components/Settings/SettingsPageHeader.vue'
import { Switch, Dropdown, toast, Badge } from 'frappe-ui'
import { ref, computed, inject } from 'vue'
import EmptyState from '../../ListViews/EmptyState.vue'
import { ConfirmDelete } from '../../../utils'

const emit = defineEmits(['updateStep'])

const sources = inject('sources')

const search = ref('')
const confirmDelete = ref(false)

const sourcesList = computed(() => {
  let list = sources.data || []
  if (search.value) {
    list = list.filter(
      (source) =>
        source.name.toLowerCase().includes(search.value.toLowerCase()) ||
        source.subject.toLowerCase().includes(search.value.toLowerCase()),
    )
  }
  return list
})

function toggleLeadSyncSourceEnabled(source) {
  sources.setValue.submit(
    {
      name: source.name,
      enabled: source.enabled ? 1 : 0,
    },
    {
      onSuccess: () => {
        toast.success(
          source.enabled
            ? __('Source enabled successfully')
            : __('Source disabled successfully'),
        )
      },
      onError: (error) => {
        toast.error(error.messages[0] || __('Failed to update source'))
        // Revert the change if there was an error
        source.enabled = !source.enabled
      },
    },
  )
}

function deleteLeadSource(source) {
  confirmDelete.value = false
  sources.delete.submit(source.name, {
    onSuccess: () => {
      toast.success(__('Lead sync source deleted successfully'))
    },
    onError: (error) => {
      toast.error(error.messages[0] || __('Failed to delete lead sync source'))
    },
  })
}

function getDropdownOptions(source) {
  let options = [
    {
      label: __('Duplicate'),
      icon: 'lucide-copy',
      onClick: () => emit('updateStep', 'new-source', { ...source }),
    },
    ...ConfirmDelete({
      onConfirmDelete: () => deleteLeadSource(source),
      isConfirmingDelete: confirmDelete,
    }),
  ]

  return options
}
</script>
