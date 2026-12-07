<template>
  <div class="flex justify-center px-3 pb-4 sm:px-10">
    <Button
      iconLeft="lucide-chevrons-down"
      variant="subtle"
      :label="__('Show older emails')"
      :loading="loading"
      @click="emit('load')"
    />
  </div>
</template>

<script setup>
import { Button } from 'frappe-ui'

defineProps({ loading: { type: Boolean, default: false } })
const emit = defineEmits(['load'])
</script>
