<template>
  <div class="flex h-full flex-col gap-6 p-4 md:p-8 text-ink-gray-8">
    <!-- Header -->
    <SettingsPageHeader
      :title="__('Home Actions')"
      :description="__('Configure actions that appear on the home dropdown.')"
    >
      <template #actions>
        <Button
          v-if="document.isDirty"
          iconLeft="lucide-check"
          :label="__('Update')"
          variant="solid"
          :loading="document.loading"
          @click="updateSettings"
        />
      </template>
    </SettingsPageHeader>

    <!-- Fields -->
    <div class="flex flex-1 flex-col overflow-y-auto">
      <Grid
        v-model="document.doc.dropdown_items"
        doctype="CRM Dropdown Item"
        parentDoctype="FCRM Settings"
        parentFieldname="dropdown_items"
        :phone-columns="2"
      />
    </div>
    <div v-if="errorMessage">
      <ErrorMessage :message="__(errorMessage)" />
    </div>
  </div>
</template>
<script setup>
import SettingsPageHeader from '@/components/Settings/SettingsPageHeader.vue'
import Grid from '@/components/Controls/Grid.vue'
import { ErrorMessage } from 'frappe-ui'
import { showSettings } from '@/composables/settings'
import { useDocument } from '@/data/document'
import { ref, provide } from 'vue'

const { document, triggerOnChange } = useDocument(
  'FCRM Settings',
  'FCRM Settings',
)

provide('triggerOnChange', triggerOnChange)

const errorMessage = ref('')

function updateSettings() {
  document.save.submit(null, {
    onSuccess: () => {
      showSettings.value = false
    },
  })
}
</script>
