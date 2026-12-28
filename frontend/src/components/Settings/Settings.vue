<template>
  <Dialog
    v-model:open="showSettings"
    :size="'5xl'"
    :dismissible="!disableSettingModalOutsideClick"
    bare
    @close="activeSettingsPage = ''"
  >
    <template #default>
      <Dialog.Title class="sr-only">{{ __('Settings') }}</Dialog.Title>
      <div
        class="flex bg-surface-gray-1"
        :class="
          isMobileView ? 'h-[calc(100dvh_-_5rem)]' : 'h-[calc(100vh_-_8rem)]'
        "
      >
        <!-- phone: the page list and the open page take turns (list -> page, back button).
             v-show (inline style), not a `hidden` class: the CSS of an extension page that is loaded
             later must never be able to show the pane that is switched off -->
        <div
          v-show="!(isMobileView && mobilePageOpen)"
          ref="sidebarContainer"
          class="flex flex-col m-1 rounded-l-6 shrink-0 bg-surface-gray-1 overflow-y-auto"
          :class="isMobileView ? 'w-full' : 'w-56'"
        >
          <template v-for="(tab, i) in tabs" :key="tab.label">
            <div v-if="!tab.hideLabel && i != 0" class="mx-1 mb-0.5 mt-[5px]" />
            <div
              v-if="!tab.hideLabel"
              class="h-7.5 px-2 py-[7px] my-[3px] flex cursor-pointer gap-1.5 text-xs-medium text-ink-gray-5 transition-all duration-300 ease-in-out sticky top-0 z-10 bg-surface-gray-1"
            >
              <span>{{ __(tab.label) }}</span>
            </div>
            <nav class="space-y-[3px] px-1">
              <SidebarItem
                v-for="item in tab.items"
                :key="item.key"
                :label="item.label"
                :data-page="item.key"
                :active="activeTab?.key == item.key"
                :title="item.label"
                class="w-full"
                :class="
                  activeTab?.key != item.key && 'hover:!bg-surface-gray-3'
                "
                @click="openPage(item.key)"
              >
                <template #prefix>
                  <Icon :icon="item.icon" class="size-4 text-ink-gray-7" />
                </template>
              </SidebarItem>
            </nav>
          </template>
        </div>
        <!-- overflow-x-hidden is the safety net (rule 13: nothing in Settings scrolls
             sideways); e2e/tests/horizontal-scroll.spec.ts fails when a page
             pushes this box wider than it is, i.e. when text is cut silently -->
        <div
          v-show="!isMobileView || mobilePageOpen"
          data-settings-content
          class="flex flex-col flex-1 min-w-0 overflow-y-auto overflow-x-hidden bg-surface-elevation-2"
        >
          <div
            v-if="isMobileView"
            class="flex shrink-0 items-center border-b px-2 py-1.5"
          >
            <Button
              variant="ghost"
              iconLeft="lucide-chevron-left"
              :label="__('Settings')"
              @click="mobilePageOpen = false"
            />
          </div>
          <component :is="activeTab.component" v-if="activeTab" />
        </div>
      </div>
    </template>
  </Dialog>
</template>
<script setup>
import LucideLayoutDashboard from '~icons/lucide/layout-dashboard'
import LucideNetwork from '~icons/lucide/network'
import LucideTags from '~icons/lucide/tags'
import LucideWorkflow from '~icons/lucide/workflow'
import MonitorCogIcon from '~icons/lucide/monitor-cog'
import LucideTextCursorInput from '~icons/lucide/text-cursor-input'
import SlidersIcon from '@/components/Icons/SlidersIcon.vue'
import SparkleIcon from '@/components/Icons/SparkleIcon.vue'
import WhatsAppIcon from '@/components/Icons/WhatsAppIcon.vue'
import ERPNextIcon from '@/components/Icons/ERPNextIcon.vue'
import PhoneIcon from '@/components/Icons/PhoneIcon.vue'
import Email2Icon from '@/components/Icons/Email2Icon.vue'
import EmailTemplateIcon from '@/components/Icons/EmailTemplateIcon.vue'
import SettingsIcon from '@/components/Icons/SettingsIcon.vue'
import SettingsIcon2 from '@/components/Icons/SettingsIcon2.vue'
import Users from '@/components/Settings/Users.vue'
import Hierarchy from '@/components/Settings/Hierarchy/Hierarchy.vue'
import InviteUserPage from '@/components/Settings/InviteUserPage.vue'
import ProfilePage from '@/components/Settings/Profile/ProfilePage.vue'
import PreferencesSettings from '@/components/Settings/PreferencesSettings.vue'
import WhatsAppSettings from '@/components/Settings/WhatsAppSettings.vue'
import ERPNextSettings from '@/components/Settings/ERPNextSettings.vue'
import LeadSyncSourcePage from '@/components/Settings/LeadSyncing/LeadSyncSourcePage.vue'
import DefaultsSettings from '@/components/Settings/DefaultsSettings.vue'
import BrandSettings from '@/components/Settings/BrandSettings.vue'
import AppMenuSettings from '@/components/Settings/AppMenu/AppMenuSettings.vue'
import FormsSettings from '@/components/Settings/Forms/FormsSettings.vue'
import GeneralSettings from '@/components/Settings/GeneralSettings.vue'
import EnrichmentSettings from '@/components/Settings/Enrichment/EnrichmentSettings.vue'
import DashboardSettings from '@/components/Settings/DashboardSettings.vue'
import StatusSettings from '@/components/Settings/Statuses/StatusSettings.vue'
import WorkflowAutomationPage from '@/components/Settings/WorkflowAutomations/WorkflowAutomationPage.vue'
import EmailTemplatePage from '@/components/Settings/EmailTemplate/EmailTemplatePage.vue'
import TelephonyPage from '@/components/Settings/Telephony/TelephonyPage.vue'
import EmailConfig from '@/components/Settings/EmailConfig.vue'
import EmailDraftSettings from '@/components/Settings/EmailDraftSettings.vue'
import LucideFilePenLine from '~icons/lucide/file-pen-line'
import Icon from '@/components/Icon.vue'
import { usersStore } from '@/stores/users'
import {
  isMobileView,
  showSettings,
  activeSettingsPage,
  disableSettingModalOutsideClick,
} from '@/composables/settings'
import { isWhatsAppInstalled } from '@/composables/whatsapp'
import ExtensionSettingsPage from '@/components/Settings/ExtensionSettingsPage.vue'
import { readSettingsPages } from '@/extensions/settingsPages'
import { addExtensionPages, visibleTabs } from '@/extensions/settingsTabs'
import { settingsPageAllowed } from '@/extensions/settingsAccess'
import { Button, Dialog, Avatar, SidebarItem } from 'frappe-ui'
import { ref, markRaw, computed, watch, h, nextTick } from 'vue'
import AssignmentRulePage from './AssignmentRules/AssignmentRulePage.vue'
import ShieldCheck from '~icons/lucide/shield-check'
import LucideZap from '~icons/lucide/zap'
import SlaConfig from './Sla/SlaConfig.vue'

const { isManager, getUser } = usersStore()

const user = computed(() => getUser() || {})

// One wrapper component per extension page, created once: the tabs recompute on every
// reactive change, and a new component object would remount (reload) the open page.
const extensionPageComponents = new Map()
function extensionPageComponent(page) {
  const cacheKey = `${page.key}|${page.bundleUrl}`
  if (!extensionPageComponents.has(cacheKey)) {
    extensionPageComponents.set(
      cacheKey,
      markRaw({
        name: `ExtensionPage-${page.key}`,
        render: () => h(ExtensionSettingsPage, { page }),
      }),
    )
  }
  return extensionPageComponents.get(cacheKey)
}

// window.extensions does not change after the boot, so it is read (and its problems
// warned about) once, not on every recompute of the tabs
let extensionPagesCache = null
function getExtensionPages(builtInKeys) {
  extensionPagesCache ??= readSettingsPages(builtInKeys)
  return extensionPagesCache
}

const allTabs = computed(() => {
  let _tabs = [
    {
      id: 'user',
      label: __('User Configuration'),
      items: [
        {
          key: 'Profile',
          label: __('Profile'),
          icon: () =>
            h(Avatar, {
              size: 'xs',
              label: user.value.full_name,
              image: user.value.user_image,
            }),
          component: markRaw(ProfilePage),
        },
        {
          key: 'Preferences',
          label: __('Preferences'),
          icon: SlidersIcon,
          component: markRaw(PreferencesSettings),
        },
      ],
    },
    {
      id: 'system',
      label: __('System Configuration'),
      items: [
        {
          key: 'General',
          label: __('General'),
          component: markRaw(GeneralSettings),
          icon: SettingsIcon,
        },
        {
          key: 'Dashboard',
          label: __('Dashboard'),
          component: markRaw(DashboardSettings),
          icon: LucideLayoutDashboard,
        },
        {
          key: 'Defaults',
          label: __('Defaults'),
          component: markRaw(DefaultsSettings),
          icon: MonitorCogIcon,
        },
        {
          key: 'Brand',
          label: __('Brand'),
          icon: SparkleIcon,
          component: markRaw(BrandSettings),
        },
        {
          key: 'Statuses',
          label: __('Statuses'),
          icon: LucideTags,
          component: markRaw(StatusSettings),
        },
      ],
    },
    {
      id: 'user-management',
      label: __('User Management'),
      items: [
        {
          key: 'Users',
          label: __('Users'),
          icon: 'user',
          component: markRaw(Users),
        },
        {
          key: 'Invite User',
          label: __('Invite User'),
          icon: 'user-plus',
          component: markRaw(InviteUserPage),
        },
        {
          key: 'Sales Hierarchy',
          label: __('Sales Hierarchy'),
          icon: LucideNetwork,
          component: markRaw(Hierarchy),
        },
      ],
    },
    {
      id: 'email',
      label: __('Email'),
      items: [
        {
          key: 'Accounts',
          label: __('Accounts'),
          icon: Email2Icon,
          component: markRaw(EmailConfig),
        },
        {
          key: 'Templates',
          label: __('Templates'),
          icon: EmailTemplateIcon,
          component: markRaw(EmailTemplatePage),
        },
        {
          key: 'Drafts',
          label: __('Drafts'),
          icon: LucideFilePenLine,
          component: markRaw(EmailDraftSettings),
        },
      ],
    },
    {
      id: 'automation',
      label: __('Automation & Rules'),
      items: [
        {
          key: 'Workflow Automations',
          label: __('Workflow Automations'),
          icon: LucideWorkflow,
          component: markRaw(WorkflowAutomationPage),
          condition: () => window.has_automation_engine,
        },
        {
          key: 'Assignment Rules',
          label: __('Assignment Rules'),
          icon: markRaw(h(SettingsIcon2, { class: 'rotate-90' })),
          component: markRaw(AssignmentRulePage),
        },
        {
          key: 'SLA Policies',
          label: __('SLA Policies'),
          icon: markRaw(h(ShieldCheck)),
          component: markRaw(SlaConfig),
        },
        {
          key: 'Forms',
          label: __('Forms'),
          component: markRaw(FormsSettings),
          icon: markRaw(LucideTextCursorInput),
        },
        {
          key: 'Enrichment',
          label: __('Enrichment'),
          component: markRaw(EnrichmentSettings),
          icon: markRaw(LucideZap),
        },
      ],
    },
    {
      id: 'customization',
      label: __('Customization'),
      items: [
        {
          key: 'App menu',
          label: __('App menu'),
          component: markRaw(AppMenuSettings),
          icon: 'menu',
        },
      ],
    },
    {
      id: 'integrations',
      label: __('Integrations', null, 'FCRM'),
      items: [
        {
          key: 'Telephony',
          label: __('Telephony'),
          icon: PhoneIcon,
          component: markRaw(TelephonyPage),
        },
        {
          key: 'WhatsApp',
          label: __('WhatsApp'),
          icon: WhatsAppIcon,
          component: markRaw(WhatsAppSettings),
          condition: () => isWhatsAppInstalled.value,
        },
        {
          key: 'ERPNext',
          label: __('ERPNext'),
          icon: ERPNextIcon,
          component: markRaw(ERPNextSettings),
        },
        {
          key: 'Lead Syncing',
          label: __('Lead Syncing'),
          icon: 'refresh-cw',
          component: markRaw(LeadSyncSourcePage),
        },
      ],
    },
  ]

  // Pages other apps registered (hook `crm_settings_pages`) join their group
  const builtInKeys = _tabs.flatMap((tab) => tab.items.map((item) => item.key))
  addExtensionPages(_tabs, getExtensionPages(builtInKeys), {
    component: extensionPageComponent,
    label: __,
  })

  return _tabs
})

// Users without manager rights see no page but their own (plan Q6); the server decides
// from the permissions behind each page, the role check is only the fallback
const tabs = computed(() =>
  visibleTabs(allTabs.value, (key) => settingsPageAllowed(key, isManager)),
)

const activeTab = ref(tabs.value[0].items[0])
const sidebarContainer = ref(null)

function setActiveTab(tabName) {
  const pages = tabs.value.flatMap((tab) => tab.items)
  activeTab.value =
    pages.find((page) => page.key === tabName) ||
    nextVisiblePage(tabName, pages) ||
    pages[0]
}

// A page the user cannot see opens the first one they can see after it.
function nextVisiblePage(tabName, pages) {
  const order = allTabs.value.flatMap((tab) => tab.items.map((item) => item.key))
  const start = order.indexOf(tabName)
  if (!tabName || start === -1) return null
  return order
    .slice(start + 1)
    .map((key) => pages.find((page) => page.key === key))
    .find(Boolean)
}

// Scroll the settings sidebar so the active page is in view (e.g. when opened
// deep-linked from onboarding, so the user sees where they landed).
function scrollActiveIntoView() {
  nextTick(() => {
    const el = sidebarContainer.value?.querySelector(
      `[data-page="${activeTab.value?.key}"]`,
    )
    el?.scrollIntoView({ block: 'nearest' })
  })
}

// phone layout: true while a page (not the list of pages) is shown
const mobilePageOpen = ref(false)

function openPage(key) {
  activeSettingsPage.value = key
  mobilePageOpen.value = true
}

watch(activeSettingsPage, (activePage) => {
  setActiveTab(activePage)
  scrollActiveIntoView()
  // a page asked for from outside (onboarding, a link) opens at once; closing the dialog resets it
  mobilePageOpen.value = Boolean(activePage)
})
</script>
