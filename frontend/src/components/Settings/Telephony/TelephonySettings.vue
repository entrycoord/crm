<template>
  <div
    v-if="!agentProbe.fetched && !agentProbe.error"
    class="flex h-full items-center justify-center"
  >
    <LoadingIndicator class="w-4" />
  </div>
  <TelephonyAgentSettings
    v-else
    :agent-exists="agentExists"
    @updateStep="(step) => emit('updateStep', step)"
  />
</template>
<script setup>
import TelephonyAgentSettings from './TelephonyAgentSettings.vue'
import { usersStore } from '@/stores/users'
import { LoadingIndicator, createResource } from 'frappe-ui'
import { computed } from 'vue'

const emit = defineEmits(['updateStep'])

const { getUser } = usersStore()

// Does the user's telephony agent exist yet? Asked with get_value, which answers with an empty
// result for a missing record; fetching the document itself answers 404 and logs it. An error
// (no read permission) is treated like a missing agent: the form starts empty.
const agentProbe = createResource({
  url: 'frappe.client.get_value',
  params: {
    doctype: 'CRM Telephony Agent',
    filters: { name: getUser().name },
    fieldname: 'name',
  },
  auto: true,
  onError: () => {},
})

const agentExists = computed(() => Boolean(agentProbe.data?.name))
</script>
