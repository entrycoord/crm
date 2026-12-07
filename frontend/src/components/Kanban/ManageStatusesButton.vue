<template>
  <Button
    v-if="canManage"
    class="w-full"
    :label="__('Manage statuses')"
    iconLeft="lucide-tags"
    @click="open"
  />
</template>

<script setup>
import { activeSettingsPage, showSettings } from '@/composables/settings'
import { settingsPageAllowed } from '@/extensions/settingsAccess'
import { usersStore } from '@/stores/users'
import { Button } from 'frappe-ui'

// The order and colours of the status columns are set on the Statuses settings page;
// whoever may open that page (write permission on the status doctypes) gets the way
// there from the board itself.
const { isManager } = usersStore()
const canManage = settingsPageAllowed('Statuses', isManager)

function open() {
  activeSettingsPage.value = 'Statuses'
  showSettings.value = true
}
</script>
