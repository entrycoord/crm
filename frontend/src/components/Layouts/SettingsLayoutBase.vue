<template>
  <div class="flex flex-col h-full w-full text-ink-gray-8">
    <!-- Header -->
    <SettingsPageHeader
      class="p-4 md:p-8"
      :title="title"
      :description="description"
    >
      <template v-if="Boolean($slots['title'])" #title>
        <slot name="title" />
      </template>
      <template v-if="Boolean($slots['title-suffix'])" #title-suffix>
        <slot name="title-suffix" />
      </template>
      <template v-if="Boolean($slots['description'])" #description>
        <slot name="description" />
      </template>
      <template v-if="Boolean($slots['header-actions'])" #actions>
        <slot name="header-actions" />
      </template>
    </SettingsPageHeader>
    <div
      v-if="Boolean($slots['header-bottom'])"
      class="p-4 pt-0 md:p-8 md:pt-0"
    >
      <slot name="header-bottom" />
    </div>
    <div class="h-full overflow-y-auto p-4 pt-0 md:p-8 md:pt-0">
      <slot name="content" />
    </div>
  </div>
</template>

<script setup>
import SettingsPageHeader from '@/components/Settings/SettingsPageHeader.vue'

defineProps({
  title: { type: String, default: '' },
  description: { type: String, default: '' },
})
</script>
