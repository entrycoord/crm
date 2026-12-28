import { describe, expect, it, vi } from 'vitest'

const state = vi.hoisted(() => ({ settings: null }))
vi.mock('@/stores/settings', async () => {
  const { ref } = await import('vue')
  state.settings = ref({})
  return { getSettings: () => ({ settings: state.settings }) }
})
vi.mock('frappe-ui', () => ({ createResource: () => ({ data: null }) }))
vi.mock('@/utils', () => ({ sanitizeHTML: (s) => s }))
vi.mock('@/composables/settings', async () => {
  const { ref } = await import('vue')
  return { showSettings: ref(false), activeSettingsPage: ref('') }
})
vi.mock('@/utils/spriteIcon', () => ({ spriteIcon: (icon) => icon }))

import { useAppMenu } from '@/composables/appMenu'

const rows = [
  { name1: 'settings', label: 'Settings', type: 'Route', is_standard: 1 },
  { name1: 'login_to_fc', label: 'Login', type: 'Route', is_standard: 1 },
  { name1: 'help', label: 'Help', type: 'Route', is_standard: 1 },
  { name1: 'about', label: 'About', type: 'Route', is_standard: 1, parent_submenu: 'help' },
]
const options = () => useAppMenu(() => rows).groups.value.flatMap((g) => g.options)
const helpEntries = () => options().find((o) => o.label === 'Help').submenu.map((o) => o.label)

describe('app menu', () => {
  it('offers no hosting account entry, even where the saved row still exists', () => {
    expect(options().map((o) => o.label)).toEqual(['Settings', 'Help'])
  })

  it('shows Documentation inside Help only with a configured help URL', () => {
    state.settings.value = {}
    expect(helpEntries()).toEqual(['About'])
    state.settings.value = { help_url: 'https://help.example.com' }
    expect(helpEntries()).toEqual(['Documentation', 'About'])
  })
})
