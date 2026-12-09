<template>
  <Button
    v-if="canCopyLead"
    icon="lucide-copy"
    :tooltip="__('Copy lead')"
    :aria-label="__('Copy lead')"
    :loading="busy"
    @click="copy"
  />
</template>

<script setup>
import { canCopyLead } from '@/composables/leadCopy'
import { createDialog } from '@/utils/dialogs'
import { renderFieldLayoutDialog } from '@/utils/renderFieldLayoutDialog'
import { Button, call, toast } from 'frappe-ui'
import { ref } from 'vue'
import { useRouter } from 'vue-router'

const props = defineProps({
  lead: { type: String, required: true },
})

const router = useRouter()
const busy = ref(false)

const OPTIONS_URL = 'crm.api.lead_copy.get_lead_copy_options'
const COPY_URL = 'crm.api.lead_copy.copy_lead'

function errorMessage(error) {
  return (
    error?.messages?.[0] || error?.message || __('The lead could not be copied')
  )
}

// The copy: the fields the setting lists are asked first (with the values of this lead), the rest is copied as it is
async function copy() {
  if (busy.value) return
  busy.value = true
  let options
  try {
    options = await call(OPTIONS_URL, { lead: props.lead })
  } catch (error) {
    toast.error(errorMessage(error))
    return
  } finally {
    busy.value = false
  }
  if (!options?.enabled) {
    toast.error(__('Copying a lead is not switched on'))
    return
  }
  if (options.skipped?.length) {
    // a field of the setting was removed from the lead: it is left out, the copy still works
    console.warn('Lead copy: fields no longer available:', options.skipped)
  }
  const fields = options.fields || []
  if (!fields.length) {
    confirmCopy()
    return
  }
  askAndCopy(fields)
}

function askAndCopy(fields) {
  // the dialog translates its title and button labels itself and looks the icons up by the English text
  renderFieldLayoutDialog({
    title: 'Copy lead',
    doctype: 'CRM Lead',
    fieldnames: fields.map((field) => field.fieldname),
    defaults: Object.fromEntries(
      fields.map((field) => [field.fieldname, field.default]),
    ),
    submitLabel: 'Copy',
    cancelLabel: 'Cancel',
    onSubmit: async (data) => {
      const changes = Object.fromEntries(
        fields.map((field) => [field.fieldname, data[field.fieldname]]),
      )
      // a failure stays in the dialog with its reason; nothing was created
      await send(changes)
    },
  })
}

function confirmCopy() {
  createDialog({
    title: __('Copy lead'),
    message: __(
      'The copy starts with its own status and without the history of this lead.',
    ),
    actions: [
      {
        label: __('Copy'),
        iconLeft: 'lucide-copy',
        variant: 'solid',
        onClick: async ({ close }) => {
          try {
            await send({})
            close()
          } catch (error) {
            toast.error(errorMessage(error))
          }
        },
      },
    ],
  })
}

async function send(changes) {
  let name
  try {
    name = await call(COPY_URL, { lead: props.lead, changes })
  } catch (error) {
    throw new Error(errorMessage(error), { cause: error })
  }
  toast.success(__('Lead copied'))
  router.push({ name: 'Lead', params: { leadId: name } })
}
</script>
