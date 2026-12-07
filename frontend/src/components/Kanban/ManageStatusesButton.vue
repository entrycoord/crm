<template>
  <Button
    v-if="isManager()"
    class="w-full"
    :label="__('Manage statuses')"
    iconLeft="lucide-tags"
    @click="open"
  />
</template>

<script setup>
import { activeSettingsPage, showSettings } from '@/composables/settings'
import { usersStore } from '@/stores/users'
import { Button } from 'frappe-ui'

// The order and colours of the status columns are set on the Statuses settings page;
// managers get the way there from the board itself.
const { isManager } = usersStore()

function open() {
  activeSettingsPage.value = 'Statuses'
  showSettings.value = true
}
</script>
