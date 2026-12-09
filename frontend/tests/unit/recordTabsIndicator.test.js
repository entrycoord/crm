import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'

globalThis.__ = (text) => String(text)

vi.mock('frappe-ui', () => ({
  Button: { render: () => h('button') },
  Dropdown: { render: (ctx) => h('div', ctx.$slots.default?.()) },
}))

vi.mock('@/components/Icon.vue', () => ({
  default: { render: () => h('svg') },
}))

const { default: RecordTabs } = await import('@/components/RecordTabs.vue')

const TABS = [
  { value: 'activity', label: 'Activity' },
  { value: 'emails', label: 'Emails' },
]
const mounted = []

async function mountTabs(modelValue) {
  const root = document.createElement('div')
  document.body.appendChild(root)
  const app = createApp({
    render: () => h(RecordTabs, { tabs: TABS, modelValue }),
  })
  app.mount(root)
  mounted.push({ app, root })
  await nextTick()
  return root
}

afterEach(() => {
  for (const { app, root } of mounted.splice(0)) {
    app.unmount()
    root.remove()
  }
})

describe('RecordTabs active tab indicator', () => {
  it('the active tab has a bottom line whose colour class really exists in the CSS', async () => {
    const root = await mountTabs('emails')
    const [activity, emails] = root.querySelectorAll('[role=tab]')
    expect(emails.getAttribute('aria-selected')).toBe('true')
    const classes = emails.className.split(/\s+/)
    expect(classes).toContain('after:absolute')
    expect(classes).toContain('after:bottom-0')
    expect(classes).toContain('after:h-px')
    // the frappe-ui colour preset has no `outline` background colour: `after:bg-outline-gray-8` made no CSS (R1)
    expect(classes).toContain('after:bg-[var(--outline-gray-8)]')
    expect(classes).not.toContain('after:bg-outline-gray-8')
    expect(activity.className).not.toContain('after:bg-')
  })
})
