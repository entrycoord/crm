import { createApp, h } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

// One help switch: `help_url` of the settings document. Empty/missing hides the
// "Documentation" buttons and entries and the "?" links; set shows them all,
// pointing at that one URL.
const state = vi.hoisted(() => ({ settings: null }))
vi.mock('@/stores/settings', async () => {
  const { ref } = await import('vue')
  state.settings = ref({})
  return { getSettings: () => ({ settings: state.settings }) }
})
vi.mock('frappe-ui', async () => {
  const { h } = await import('vue')
  return {
    Button: { props: ['label', 'href', 'ariaLabel'], setup: (p, { slots, attrs }) => () => h(p.href ? 'a' : 'button', { href: p.href, 'aria-label': p.ariaLabel || attrs['aria-label'] }, [p.label, slots.default?.()]) },
    Dropdown: { template: '<div><slot /></div>' },
    TextInput: { template: '<input />' },
    Badge: { template: '<span />' },
    Tooltip: { props: ['text'], template: '<span><slot /></span>' },
  }
})
vi.mock('@/components/Icon.vue', () => ({ default: { template: '<i />' } }))

import DocsLink from '@/components/Settings/DocsLink.vue'
import EmptyState from '@/components/ListViews/EmptyState.vue'
const URL_SET = 'https://help.example.com/crm'
let app, root
function mount(component, props = {}) {
  root = document.createElement('div')
  document.body.append(root)
  app = createApp({ render: () => h(component, props) })
  app.config.globalProperties.__ = (msg, args = []) => msg.replace(/{(\d+)}/g, (_, i) => args[i])
  app.component('Button', { props: ['label', 'href'], setup: (p) => () => h(p.href ? 'a' : 'button', { href: p.href }, p.label) })
  app.mount(root)
  return root
}
beforeEach(() => {
  state.settings.value = {}
  globalThis.__ = (msg, args = []) => msg.replace(/{(\d+)}/g, (_, i) => args[i])
})
afterEach(() => {
  app?.unmount()
  root?.remove()
  vi.restoreAllMocks()
})

describe('settings "?" link (DocsLink)', () => {
  it('renders nothing without a help URL', () => {
    expect(mount(DocsLink).querySelector('a')).toBeNull()
  })
  it('links to the help URL when set', () => {
    state.settings.value = { help_url: URL_SET }
    const link = mount(DocsLink).querySelector('a')
    expect(link.getAttribute('href')).toBe(URL_SET)
    expect(link.getAttribute('target')).toBe('_blank')
  })
})

describe('empty list "Documentation" button (EmptyState)', () => {
  const props = { name: 'Lead', docs: true }
  it('is hidden without a help URL', () => {
    expect(mount(EmptyState, props).textContent).not.toContain('Documentation')
  })
  it('is hidden when the page does not ask for it', () => {
    state.settings.value = { help_url: URL_SET }
    expect(mount(EmptyState, { name: 'Lead' }).textContent).not.toContain('Documentation')
  })
  it('shows and points at the help URL when set', () => {
    state.settings.value = { help_url: URL_SET }
    const a = mount(EmptyState, props).querySelector('a')
    expect(a.textContent).toContain('Documentation')
    expect(a.getAttribute('href')).toBe(URL_SET)
  })
})
