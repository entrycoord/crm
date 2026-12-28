import { useDemoData } from '@/composables/demoData'
import { usersStore } from '@/stores/users'
import { computed } from 'vue'

const URGENCY = { gray: 1, blue: 1, amber: 2, red: 3 }

/**
 * The notices above the avatar, in `SidebarCard`'s shape, most urgent first: in this
 * build only the sample data (no trial, billing or signup notices).
 */
export function useSidebarNotices() {
  const { isManager } = usersStore()
  const { isDemoDataCreated, clearDemoData } = useDemoData()

  const notices = computed(() =>
    [isManager() && isDemoDataCreated.value && sampleDataNotice(clearDemoData)]
      .filter(Boolean)
      .map((notice) => ({ ...notice, urgent: URGENCY[notice.theme] > 1 }))
      // `sort` is stable, so notices of one urgency keep the order above.
      .sort((a, b) => URGENCY[b.theme] - URGENCY[a.theme]),
  )

  return { notices }
}

function sampleDataNotice(clearDemoData) {
  return {
    key: 'sample-data',
    theme: 'gray',
    title: __('Your CRM has sample data'),
    description: __(
      "Clear it when you're ready to add your own leads and deals.",
    ),
    dismissible: false,
    action: { label: __('Clear sample data'), onClick: clearDemoData },
  }
}
