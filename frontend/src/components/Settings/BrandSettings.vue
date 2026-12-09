<template>
  <div
    class="flex h-full flex-col gap-6 px-4 py-4 md:px-6 md:py-8 text-ink-gray-8"
  >
    <!-- Header -->
    <SettingsPageHeader
      :title="__('Brand Settings')"
      :description="__('Configure your brand name, logo and favicon.')"
      class="px-2"
    >
      <template #actions>
        <Button
          v-if="settings.isDirty"
          iconLeft="lucide-check"
          :label="__('Update')"
          variant="solid"
          :loading="settings.loading"
          @click="updateSettings"
        />
      </template>
    </SettingsPageHeader>

    <!-- Fields -->
    <div class="flex flex-1 flex-col p-2 gap-4 overflow-y-auto">
      <!-- Brand Anm -->
      <div class="flex items-center justify-between flex-wrap gap-x-4 gap-y-2">
        <div class="flex flex-col min-w-0 flex-1 basis-48">
          <div
            v-truncate-tip
            class="text-p-base-medium text-ink-gray-7 truncate"
          >
            {{ __('Brand Name') }}
          </div>
          <div class="text-p-sm text-ink-gray-5">
            {{ __('Set the name of your brand. Appears in the left sidebar.') }}
          </div>
        </div>
        <div class="flex items-center gap-2">
          <FormControl
            v-model="settings.doc.brand_name"
            type="text"
            size="md"
            :placeholder="__('Enter Brand Name')"
          />
        </div>
      </div>
      <div class="h-px border-t border-outline-elevation-2" />

      <!-- logo -->
      <div class="flex flex-col justify-between gap-4">
        <div class="flex flex-1 flex-wrap items-center gap-x-5 gap-y-3">
          <div
            class="flex size-20 shrink-0 items-center justify-center rounded-4 border border-outline-elevation-2"
          >
            <img
              v-if="settings.doc?.brand_logo"
              :src="settings.doc?.brand_logo"
              alt="Logo"
              class="size-8 rounded-4"
            />
            <ImageIcon v-else class="size-5 text-ink-gray-4" />
          </div>
          <div class="flex min-w-0 flex-1 basis-40 flex-col gap-1">
            <span class="text-base-medium">{{ __('Brand Logo') }}</span>
            <span class="text-p-base text-ink-gray-6">
              {{
                __(
                  'Appears in the left sidebar. Recommended size is 32x32 px in PNG or SVG',
                )
              }}
            </span>
          </div>
          <div>
            <ImageUploader
              image_type="image/ico"
              :image_url="settings.doc?.brand_logo"
              @upload="(url) => (settings.doc.brand_logo = url)"
              @remove="() => (settings.doc.brand_logo = '')"
            />
          </div>
        </div>
      </div>

      <!-- favicon -->
      <div class="flex flex-col justify-between gap-4">
        <div class="flex flex-1 flex-wrap items-center gap-x-5 gap-y-3">
          <div
            class="flex size-20 shrink-0 items-center justify-center rounded-4 border border-outline-elevation-2"
          >
            <img
              v-if="settings.doc?.favicon"
              :src="settings.doc?.favicon"
              alt="Favicon"
              class="size-8 rounded-4"
            />
            <ImageIcon v-else class="size-5 text-ink-gray-4" />
          </div>
          <div class="flex min-w-0 flex-1 basis-40 flex-col gap-1">
            <span class="text-base-medium">{{ __('Favicon') }}</span>
            <span class="text-p-base text-ink-gray-6">
              {{
                __(
                  'Appears next to the title in your browser tab. Recommended size is 32x32 px in PNG or ICO',
                )
              }}
            </span>
          </div>
          <div>
            <ImageUploader
              image_type="image/ico"
              :image_url="settings.doc?.favicon"
              @upload="(url) => (settings.doc.favicon = url)"
              @remove="() => (settings.doc.favicon = '')"
            />
          </div>
        </div>
      </div>
    </div>
  </div>
</template>
<script setup>
import SettingsPageHeader from '@/components/Settings/SettingsPageHeader.vue'
import ImageIcon from '~icons/lucide/image'
import ImageUploader from '@/components/Controls/ImageUploader.vue'
import { FormControl } from 'frappe-ui'
import { getSettings } from '@/stores/settings'
import { showSettings } from '@/composables/settings'

const { _settings: settings, setupBrand } = getSettings()

function updateSettings() {
  settings.save.submit(null, {
    onSuccess: () => {
      showSettings.value = false
      setupBrand()
    },
  })
}
</script>
