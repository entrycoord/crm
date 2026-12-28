<template>
  <WhatsAppSettingsPanel
    ref="panel"
    v-model:dirty="dirty"
    v-model:builder-open="disableSettingModalOutsideClick"
    class="px-4 py-4 sm:px-6 sm:py-8"
    app="crm"
    :show-append-actions="false"
  >
    <template #header="{ title, dirty: unsaved }">
      <SettingsPageHeader
        :title="title"
        :description="
          __('Manage WhatsApp templates, Flows and accounts for your CRM.')
        "
      >
        <template #title-suffix>
          <Badge
            v-if="unsaved"
            :label="__('Not Saved')"
            variant="subtle"
            theme="amber"
          />
        </template>
      </SettingsPageHeader>
    </template>
    <template #account-settings="{ controller }">
      <WhatsAppNewSenders :controller="controller" />
    </template>
  </WhatsAppSettingsPanel>
</template>

<script setup>
import SettingsPageHeader from '@/components/Settings/SettingsPageHeader.vue'
import WhatsAppNewSenders from '@/components/Settings/WhatsAppNewSenders.vue'
import { disableSettingModalOutsideClick } from '@/composables/settings'
import { useBroadcast } from '@/composables/useBroadcast'
import { WhatsAppSettings as WhatsAppSettingsPanel } from '@whatsapp/ui'
import { Badge } from 'frappe-ui'
import { onUnmounted, ref, useTemplateRef } from 'vue'

const panel = useTemplateRef('panel')
const dirty = ref(false)
const { on } = useBroadcast()

onUnmounted(() => (disableSettingModalOutsideClick.value = false))

// The template picker on a document opens this page straight onto a new template.
on('whatsapp_template_page', (data) => {
  panel.value?.newTemplate(data?.reference_doctype || '')
})
</script>
