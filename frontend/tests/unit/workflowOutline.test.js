import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, h } from 'vue'

// frappe-ui's request plugin cannot load in the node test env; the outline only needs the two
// presentational components and the capabilities module's `call`.
vi.mock('frappe-ui', () => ({
  call: vi.fn(),
  Badge: {
    props: ['label'],
    render() {
      return h('span', { 'data-badge': '' }, this.label)
    },
  },
  Tooltip: {
    props: ['text', 'disabled'],
    render() {
      return h(
        'span',
        { 'data-tooltip': this.text || '' },
        this.$slots.default?.(),
      )
    },
  },
}))

// `~icons/*` resolve to an empty stub in tests, which Vue refuses to render
vi.mock('~icons/lucide/triangle-alert', () => ({
  default: { render: () => h('i') },
}))
vi.mock(
  '@/components/Settings/WorkflowAutomations/workflowIcons',
  async (importOriginal) => ({
    ...(await importOriginal()),
    stepIcon: () => ({ icon: { render: () => h('i') }, tone: '' }),
  }),
)

import WorkflowOutline from '@/components/Settings/WorkflowAutomations/WorkflowOutline.vue'
import { outlineItems } from '@/components/Settings/WorkflowAutomations/workflowSummaries'
import { toTree } from '@/components/Settings/WorkflowAutomations/workflowSteps'
import { FOLLOW_UP_FLOW } from '../helpers/followUpFlow'

globalThis.__ = (text, args) =>
  (args || []).reduce((out, arg, index) => out.replace(`{${index}}`, arg), text)

let mounted = []
function render(props) {
  const root = document.createElement('div')
  document.body.appendChild(root)
  const app = createApp({ render: () => h(WorkflowOutline, props) })
  app.config.globalProperties.__ = globalThis.__
  app.mount(root)
  mounted.push({ app, root })
  return root
}

afterEach(() => {
  mounted.forEach(({ app, root }) => {
    app.unmount()
    root.remove()
  })
  mounted = []
})

const ctx = {
  actionSchema: (type) =>
    ({
      SetFieldValue: { label: 'Set Field Value' },
      SendCRMEmail: { label: 'Email the Lead' },
      CreateDocument: { label: 'Create Document' },
    })[type] || null,
  targetDoctype: () => 'CRM Lead',
  fieldLabel: () => null,
  hasFields: () => false,
  eventLabel: (name) => name,
  relationshipLabel: () => null,
}

const trigger = {
  icon: { render: () => h('i') },
  tone: '',
  label: 'Field value changes',
  kicker: 'Trigger',
  lines: ['on CRM Lead', 'Status changes to Quoted'],
}

describe('WorkflowOutline', () => {
  const items = outlineItems(toTree(FOLLOW_UP_FLOW), ctx)

  it('lists the trigger lines and every numbered step of the 10-step flow', () => {
    const root = render({ trigger, items })
    const text = root.textContent

    expect(text).toContain('Field value changes')
    expect(text).toContain('Status changes to Quoted')
    ;['3.1.1', '3.1.2', '3.2', '5.1'].forEach((number) =>
      expect(text).toContain(number),
    )
    expect(root.querySelectorAll('ol > li').length).toBe(10)
  })

  it('names the arms a branch has and leaves the empty ones out', () => {
    const root = render({ trigger, items })
    const text = root.textContent

    expect(text).toContain('True')
    expect(text).toContain('False')
    expect(text).not.toContain('Nothing here')
  })

  it('keeps the author key of a step out of the visible text (tooltip of its number only), and never shows raw Python', () => {
    const root = render({ trigger, items })

    expect(root.textContent).not.toContain('followup_basic')
    const keyed = [...root.querySelectorAll('[title]')].map((el) =>
      el.getAttribute('title'),
    )
    expect(keyed).toContain('Step name: followup_basic')
    expect(root.textContent).not.toMatch(/context\[|doc\.get|\{\{/)
  })

  it('keeps the full text of a step in its tooltip (the Python stays out of the visible text)', () => {
    const root = render({ trigger, items })
    const tips = [...root.querySelectorAll('[data-tooltip]')].map((el) =>
      el.getAttribute('data-tooltip'),
    )

    expect(tips.some((tip) => tip.includes('Timed Out'))).toBe(true)
  })

  it('marks a step it could not describe fully with a notice', () => {
    const missing = outlineItems(toTree(FOLLOW_UP_FLOW), {
      ...ctx,
      actionSchema: () => null,
    })
    const root = render({ trigger, items: missing })

    expect(root.querySelectorAll('[data-tooltip]').length).toBeGreaterThan(0)
    expect(root.textContent).toContain('Send CRM Email')
    expect(
      [...root.querySelectorAll('[data-tooltip]')].some(
        (el) =>
          el.getAttribute('data-tooltip') ===
          'The definition of this action is not available',
      ),
    ).toBe(true)
  })

  it('says so when the flow has no steps, and survives no trigger or junk items', () => {
    expect(render({ trigger, items: [] }).textContent).toContain(
      'This flow has no steps yet',
    )
    expect(() => render({ items: [] })).not.toThrow()
    expect(() => render({})).not.toThrow()
  })

  it('wraps long text instead of scrolling: no nowrap or fixed widths in the markup', () => {
    const root = render({ trigger, items })

    expect(root.innerHTML).not.toMatch(
      /whitespace-nowrap|overflow-x-auto|\bw-\[\d/,
    )
  })
})
