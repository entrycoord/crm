<template>
  <SettingsLayoutBase
    :title="__('Email Drafts')"
    :description="
      __(
        'Users can save an email as a draft on the server, list the drafts of a lead or deal and continue them on any computer.',
      )
    "
  >
    <template #title>
      <div class="flex items-center gap-2">
        <h2 class="flex gap-2 text-2xl-semibold leading-none h-5">
          {{ __('Email Drafts') }}
        </h2>
        <Badge
          v-if="isDirty"
          :label="__('Not Saved')"
          variant="subtle"
          theme="amber"
        />
      </div>
    </template>
    <template #header-actions>
      <Button
        v-if="isDirty"
        iconLeft="lucide-check"
        :label="__('Update')"
        variant="solid"
        :loading="saving"
        @click="save"
      />
    </template>
    <template #content>
      <div
        v-if="!loaded"
        class="flex h-40 items-center justify-center"
        data-testid="email-draft-settings-loading"
      >
        <LoadingIndicator class="size-6" />
      </div>
      <div
        v-else
        class="flex min-w-0 flex-col"
        data-testid="email-draft-settings"
      >
        <div
          v-if="loadFailed"
          class="mb-3 flex min-w-0 items-start gap-2 rounded-5 border border-outline-amber-2 bg-surface-amber-1 p-3 text-p-sm text-ink-gray-8"
        >
          <LucideTriangleAlert class="mt-0.5 size-4 shrink-0" />
          <span class="break-words">
            {{
              __(
                'The current settings could not be read. The defaults are shown; nothing changes until you press Update.',
              )
            }}
          </span>
        </div>

        <div class="flex items-center justify-between gap-4 py-3 px-2">
          <div class="flex min-w-0 flex-col">
            <div class="text-p-base-medium text-ink-gray-7">
              {{ __('Enable email drafts') }}
            </div>
            <div class="text-p-sm text-ink-gray-5">
              {{
                __(
                  'Off: the email box only keeps its text in this browser, as before.',
                )
              }}
            </div>
          </div>
          <Switch v-model="form.enabled" size="sm" />
        </div>

        <template v-if="form.enabled">
          <div class="h-px border-t mx-2 border-outline-gray-modals" />
          <div class="flex items-center justify-between gap-4 py-3 px-2">
            <div class="flex min-w-0 flex-col">
              <div class="text-p-base-medium text-ink-gray-7">
                {{ __('Save drafts automatically') }}
              </div>
              <div class="text-p-sm text-ink-gray-5">
                {{
                  __(
                    'Off: a draft is saved only when the user presses Save draft or hides the email box.',
                  )
                }}
              </div>
            </div>
            <Switch v-model="form.autosave" size="sm" />
          </div>

          <div
            v-if="form.autosave"
            class="flex items-center justify-between gap-4 py-3 px-2"
          >
            <div class="flex min-w-0 flex-col">
              <div class="text-p-base-medium text-ink-gray-7">
                {{ __('Auto-save after') }}
              </div>
              <div class="text-p-sm text-ink-gray-5">
                {{
                  __(
                    'Idle time after the last change before the draft goes to the server.',
                  )
                }}
              </div>
            </div>
            <Select
              v-model="form.autosaveSeconds"
              :options="secondsOptions"
              class="!w-32 shrink-0"
            />
          </div>

          <div class="h-px border-t mx-2 border-outline-gray-modals" />
          <div class="flex items-center justify-between gap-4 py-3 px-2">
            <div class="flex min-w-0 flex-col">
              <div class="text-p-base-medium text-ink-gray-7">
                {{ __('Keep drafts for (days)') }}
              </div>
              <div class="text-p-sm text-ink-gray-5">
                {{
                  __(
                    'A draft not changed for this long is deleted. 0 keeps drafts for ever. Empty drafts go after one day.',
                  )
                }}
              </div>
            </div>
            <FormControl
              v-model="form.retentionDays"
              type="number"
              min="0"
              class="w-24 shrink-0"
            />
          </div>
          <div
            v-if="Number(form.retentionDays) > 0"
            class="flex items-center justify-between gap-4 py-3 px-2"
          >
            <div class="flex min-w-0 flex-col">
              <div class="text-p-base-medium text-ink-gray-7">
                {{ __('Warn before deletion (days)') }}
              </div>
              <div class="text-p-sm text-ink-gray-5">
                {{
                  __(
                    'Drafts about to expire are marked in the list, with a button to keep them. 0 = no warning period.',
                  )
                }}
              </div>
              <ErrorMessage v-if="warningError" :message="warningError" />
            </div>
            <FormControl
              v-model="form.warningDays"
              type="number"
              min="0"
              class="w-24 shrink-0"
            />
          </div>

          <div class="h-px border-t mx-2 border-outline-gray-modals" />
          <div class="flex min-w-0 flex-col gap-3 py-3 px-2">
            <div class="flex min-w-0 flex-col">
              <div class="text-p-base-medium text-ink-gray-7">
                {{ __('Who is told about the cleanup') }}
              </div>
              <div class="text-p-sm text-ink-gray-5">
                {{
                  __(
                    'They get one summary of each daily cleanup. When a cleanup fails and nobody is named, the System Managers are told.',
                  )
                }}
              </div>
            </div>
            <MultiSelect
              v-model="form.notifyRoles"
              :options="roleOptions"
              :label="__('Roles')"
              :placeholder="__('Choose roles')"
            />
            <MultiSelect
              v-model="form.notifyUsers"
              :options="userOptions"
              :label="__('Users')"
              :placeholder="__('Choose users')"
            />
          </div>

          <div class="h-px border-t mx-2 border-outline-gray-modals" />
          <div class="flex min-w-0 flex-col gap-2 py-3 px-2">
            <div class="flex min-w-0 flex-wrap items-center gap-2">
              <Button
                :label="__('Preview cleanup')"
                icon-left="lucide-list-checks"
                :loading="previewing"
                @click="runPreview"
              />
              <span
                v-if="previewText"
                class="min-w-0 break-words text-p-sm text-ink-gray-7"
                data-testid="email-draft-preview"
              >
                {{ previewText }}
              </span>
            </div>
            <p class="text-p-sm text-ink-gray-5">
              {{
                __(
                  'Shows what the next daily cleanup would delete or warn about. Nothing is changed.',
                )
              }}
            </p>
          </div>
        </template>
      </div>
    </template>
  </SettingsLayoutBase>
</template>

<script setup>
import SettingsLayoutBase from '@/components/Layouts/SettingsLayoutBase.vue'
import { disableSettingModalOutsideClick } from '@/composables/settings'
import { reloadEmailDraftConfig } from '@/email-drafts/useEmailDraftConfig'
import { getSettings } from '@/stores/settings'
import {
  Badge,
  Button,
  ErrorMessage,
  FormControl,
  LoadingIndicator,
  MultiSelect,
  Select,
  Switch,
  call,
  toast,
} from 'frappe-ui'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import LucideTriangleAlert from '~icons/lucide/triangle-alert'

const SECONDS = ['5', '10', '30', '60']

const emptyForm = () => ({
  enabled: false,
  autosave: true,
  autosaveSeconds: '5',
  retentionDays: 90,
  warningDays: 14,
  notifyRoles: [],
  notifyUsers: [],
})

const form = ref(emptyForm())
const initial = ref(null)
const loaded = computed(() => initial.value !== null)
const loadFailed = ref(false)
const saving = ref(false)
const choices = ref({ roles: [], users: [] })

// A setting that is missing (removed field, older database) shows its default
const numberOr = (value, fallback) =>
  value === null || value === undefined || value === ''
    ? fallback
    : Number(value)

function toForm(data) {
  const seconds = String(data.email_draft_autosave_seconds || '5')
  return {
    enabled: Boolean(Number(data.enable_email_drafts)),
    autosave:
      data.email_draft_autosave == null
        ? true
        : Boolean(Number(data.email_draft_autosave)),
    autosaveSeconds: SECONDS.includes(seconds) ? seconds : '5',
    retentionDays: numberOr(data.email_draft_retention_days, 90),
    warningDays: numberOr(data.email_draft_expiry_warning_days, 14),
    notifyRoles: (data.email_draft_notify_roles || []).map((row) => row.role),
    notifyUsers: (data.email_draft_notify_users || []).map((row) => row.user),
  }
}

function applyData(data) {
  form.value = toForm(data)
  initial.value = JSON.stringify(form.value)
}

async function load() {
  try {
    applyData(
      await call('frappe.client.get', {
        doctype: 'FCRM Settings',
        name: 'FCRM Settings',
      }),
    )
  } catch (error) {
    // never a blank page: the defaults are shown and the person is told
    console.warn('The email draft settings could not be read', error)
    loadFailed.value = true
    applyData({})
  }
  try {
    choices.value = await call('crm.api.email_draft.get_notify_choices')
  } catch (error) {
    console.warn('The roles and users to pick from could not be read', error)
  }
}
load()

const secondsOptions = computed(() =>
  SECONDS.map((seconds) => ({
    label: __('{0} seconds', [seconds]),
    value: seconds,
  })),
)

// A saved name that no longer exists keeps a row of its own, so it can be removed
function withSaved(options, saved) {
  const known = new Set(options.map((option) => option.value))
  return [
    ...saved
      .filter((value) => !known.has(value))
      .map((value) => ({ label: value, value })),
    ...options,
  ]
}
const roleOptions = computed(() =>
  withSaved(
    choices.value.roles.map((role) => ({ label: __(role), value: role })),
    form.value.notifyRoles,
  ),
)
const userOptions = computed(() =>
  withSaved(
    choices.value.users.map((user) => ({
      label: user.full_name ? `${user.full_name} (${user.name})` : user.name,
      value: user.name,
    })),
    form.value.notifyUsers,
  ),
)

const warningError = computed(() => {
  const retention = Number(form.value.retentionDays)
  const warning = Number(form.value.warningDays)
  if (retention > 0 && warning >= retention) {
    return __(
      'The warning period must be shorter than the time drafts are kept.',
    )
  }
  return ''
})

const isDirty = computed(
  () => loaded.value && JSON.stringify(form.value) !== initial.value,
)

// Blocks outside clicks while changes are unsaved
watch(isDirty, (dirty) => (disableSettingModalOutsideClick.value = dirty))
onBeforeUnmount(() => (disableSettingModalOutsideClick.value = false))

async function save() {
  if (warningError.value) {
    toast.error(warningError.value)
    return
  }
  saving.value = true
  try {
    const data = await call('frappe.client.set_value', {
      doctype: 'FCRM Settings',
      name: 'FCRM Settings',
      fieldname: {
        enable_email_drafts: form.value.enabled ? 1 : 0,
        email_draft_autosave: form.value.autosave ? 1 : 0,
        email_draft_autosave_seconds: form.value.autosaveSeconds,
        email_draft_retention_days: Number(form.value.retentionDays) || 0,
        email_draft_expiry_warning_days: Number(form.value.warningDays) || 0,
        email_draft_notify_roles: form.value.notifyRoles.map((role) => ({
          role,
        })),
        email_draft_notify_users: form.value.notifyUsers.map((user) => ({
          user,
        })),
      },
    })
    loadFailed.value = false
    applyData(data)
    toast.success(__('Settings updated successfully'))
    // the email boxes already open follow the new setting
    reloadEmailDraftConfig()
    getSettings()._settings.reload()
  } catch (error) {
    toast.error(error?.messages?.[0] || __('Failed to save settings'))
  } finally {
    saving.value = false
  }
}

// The dry run of the retention job: what it would delete or warn about now
const previewing = ref(false)
const plan = ref(null)
const previewText = computed(() => {
  if (!plan.value) return ''
  const toDelete = (plan.value.to_delete || []).length
  const warned = (plan.value.warned || []).length
  if (!plan.value.enabled)
    return __('Email drafts are switched off, so the cleanup does nothing.')
  if (!toDelete && !warned)
    return __('Nothing would be deleted or warned about.')
  return __('Would delete {0} and warn about {1}.', [toDelete, warned])
})

async function runPreview() {
  previewing.value = true
  try {
    plan.value = await call('crm.api.email_draft.preview_cleanup')
  } catch (error) {
    toast.error(error?.messages?.[0] || __('The preview could not be made.'))
  } finally {
    previewing.value = false
  }
}
</script>
