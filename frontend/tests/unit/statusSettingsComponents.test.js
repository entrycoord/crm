import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'

globalThis.__ = (text, replace = []) =>
  String(text).replace(/\{(\d+)\}/g, (_, i) => replace[i] ?? '')

vi.mock('frappe-ui', () => {
  const Button = {
    props: ['label', 'iconLeft', 'icon', 'disabled', 'tooltip'],
    emits: ['click'],
    render() {
      return h(
        'button',
        {
          'data-icon': this.iconLeft || this.icon,
          'data-tooltip': this.tooltip,
          disabled: this.disabled || undefined,
          onClick: () => this.$emit('click'),
        },
        this.label,
      )
    },
  }
  return {
    Badge: {
      props: ['label'],
      render() {
        return h('span', { 'data-badge': '' }, this.label)
      },
    },
    Button,
    Popover: {
      render() {
        return h('span')
      },
    },
    ErrorMessage: {
      props: ['message'],
      render() {
        return h('p', { 'data-error': '' }, this.message)
      },
    },
    LoadingIndicator: {
      render() {
        return h('i', 'loading')
      },
    },
    FormControl: {
      props: ['modelValue', 'type'],
      emits: ['update:modelValue'],
      render() {
        return h('input', {
          'data-type': this.type,
          value: this.modelValue,
          onInput: (e) => this.$emit('update:modelValue', e.target.value),
        })
      },
    },
    Dialog: {
      props: ['open', 'title', 'actions'],
      render() {
        if (!this.open) return null
        return h('div', { 'data-dialog': this.title }, [
          this.$slots.default?.(),
          ...(this.actions || []).map((action) =>
            h(
              'button',
              {
                'data-action': action.label,
                'data-icon': action.iconLeft,
                disabled: action.disabled || undefined,
                onClick: () => action.onClick?.(),
              },
              action.label,
            ),
          ),
        ])
      },
    },
  }
})
vi.mock('@/components/Controls/Link.vue', () => ({
  default: {
    props: ['modelValue', 'doctype'],
    emits: ['update:modelValue'],
    render() {
      return h(
        'button',
        {
          'data-link': this.doctype,
          onClick: () => this.$emit('update:modelValue', 'Target'),
        },
        this.modelValue || 'pick',
      )
    },
  },
}))
vi.mock('@/components/Icons/IndicatorIcon.vue', () => ({
  default: { render: () => h('i') },
}))
vi.mock('@/components/ConditionsFilter/statusFilter', () => ({
  statusFilterLabel: (_doctype, name) => `L:${name}`,
}))
vi.mock('@/directives/truncateTip', () => ({ default: {} }))
vi.mock('@/utils', () => ({ parseColor: (color) => `ink-${color}` }))

import StatusMergeDialog from '@/components/Settings/Statuses/StatusMergeDialog.vue'
import StatusRow from '@/components/Settings/Statuses/StatusRow.vue'

let mounted = []
function mount(component, props, slots) {
  const root = document.createElement('div')
  document.body.appendChild(root)
  const app = createApp({ render: () => h(component, props, slots) })
  app.config.globalProperties.__ = globalThis.__
  app.directive('truncate-tip', {})
  app.mount(root)
  mounted.push({ app, root })
  return root
}
const settle = async () => {
  for (let i = 0; i < 6; i++) await nextTick()
  await Promise.resolve()
}
afterEach(() => {
  mounted.forEach(({ app, root }) => {
    app.unmount()
    root.remove()
  })
  mounted = []
})

const status = {
  name: 'New',
  color: 'blue',
  type: 'Open',
  position: 1,
  probability: 0,
  used: 3,
}
const rowProps = {
  status,
  statuses: [status, { ...status, name: 'Other' }],
  doctype: 'CRM Lead Status',
  colors: ['gray', 'blue'],
  types: ['Open', 'Won'],
  can: { create: true, write: true, delete: true },
}

describe('StatusRow', () => {
  it('a manager gets the drag handle, the editors and three icon actions with tooltips', () => {
    const root = mount(StatusRow, rowProps)
    expect(root.querySelector('.status-drag-handle')).not.toBeNull()
    expect(root.querySelectorAll('input[data-type="select"]').length).toBe(1)
    const icons = [...root.querySelectorAll('button[data-icon]')].map(
      (b) => b.dataset.icon,
    )
    expect(icons).toEqual([
      'lucide-pencil',
      'lucide-arrow-right-left',
      'lucide-trash-2',
    ])
    expect(
      root.querySelector('[data-tooltip="Move records to..."]'),
    ).not.toBeNull()
    expect(root.textContent).toContain('L:New')
  })

  it('others see a read-only row: no handle, no editor, no action, no usage', () => {
    const root = mount(StatusRow, {
      ...rowProps,
      status: { ...status, used: null },
      can: { create: false, write: false, delete: false },
    })
    expect(root.querySelector('.status-drag-handle')).toBeNull()
    expect(root.querySelector('input')).toBeNull()
    expect(root.querySelector('button')).toBeNull()
    expect(root.querySelector('[data-badge]')).toBeNull()
    expect(root.textContent).toContain('Open')
  })

  it('a used status cannot be deleted, an unused one can, the last one never', () => {
    const del = (props) =>
      mount(StatusRow, props).querySelector(
        'button[data-icon="lucide-trash-2"]',
      )
    expect(del(rowProps).disabled).toBe(true)
    expect(del({ ...rowProps, status: { ...status, used: 0 } }).disabled).toBe(
      false,
    )
    expect(
      del({ ...rowProps, status: { ...status, used: 0 }, statuses: [status] })
        .disabled,
    ).toBe(true)
  })

  it('marks the starting status and shows the probability of a deal status', () => {
    const root = mount(StatusRow, {
      ...rowProps,
      isDefault: true,
      hasProbability: true,
    })
    expect(root.textContent).toContain('Start status')
    expect(root.querySelector('input[data-type="number"]')).not.toBeNull()
  })
})

describe('StatusMergeDialog', () => {
  const preview = (extra = {}) => ({
    total: 4,
    records: [{ doctype: 'CRM Lead', label: 'Lead', count: 4, names: ['L1'] }],
    views: [],
    extensions: [],
    text_places: [],
    translations: { with_context: 0, without_context: 0 },
    type: 'Won',
    target: null,
    ...extra,
  })

  function open(overrides = {}) {
    const loadPreviewFor = vi.fn(async (_name, target) =>
      preview(target ? { target: { name: target, type: 'Open' } } : {}),
    )
    const merge = vi.fn(async () => ({}))
    const root = mount(StatusMergeDialog, {
      modelValue: true,
      status,
      doctype: 'CRM Lead Status',
      loadPreviewFor,
      merge,
      'onUpdate:modelValue': () => {},
      ...overrides,
    })
    return { root, loadPreviewFor, merge }
  }

  it('lists the references and keeps the button off until a target is chosen', async () => {
    const { root, loadPreviewFor } = open()
    await settle()
    expect(loadPreviewFor).toHaveBeenCalledWith('New', '')
    expect(root.textContent).toContain('Lead')
    const button = root.querySelector('[data-action]')
    expect(button.disabled).toBe(true)
    expect(button.dataset.icon).toBe('lucide-arrow-right-left')
    expect(root.querySelector('[data-link="CRM Lead Status"]')).not.toBeNull()
  })

  it('shows the number on the button, warns about a type change and sends the number it showed', async () => {
    const { root, merge } = open()
    await settle()
    root.querySelector('[data-link]').click()
    await settle()
    const button = root.querySelector('[data-action]')
    expect(button.textContent).toBe('Move 4 reference(s)')
    expect(button.disabled).toBe(false)
    expect(root.textContent).toContain('The type changes from Won to Open')
    button.click()
    await settle()
    expect(merge).toHaveBeenCalledWith('New', 'Target', 4)
  })

  it('shows the server reason and the fresh number when the count changed', async () => {
    let total = 4
    const loadPreviewFor = vi.fn(async (_n, target) =>
      preview({
        total,
        target: target ? { name: target, type: 'Open' } : null,
      }),
    )
    const merge = vi.fn(async () => {
      total = 6
      throw { messages: ['The number of references changed from 4 to 6.'] }
    })
    const { root } = open({ loadPreviewFor, merge })
    await settle()
    root.querySelector('[data-link]').click()
    await settle()
    root.querySelector('[data-action]').click()
    await settle()
    expect(root.querySelector('[data-error]').textContent).toContain(
      'changed from 4 to 6',
    )
    expect(root.querySelector('[data-action]').textContent).toBe(
      'Move 6 reference(s)',
    )
  })

  it('cannot confirm without the numbers: a failing preview keeps the merge disabled', async () => {
    const { root } = open({
      loadPreviewFor: vi.fn(async () => {
        throw { message: 'down' }
      }),
    })
    await settle()
    root.querySelector('[data-link]').click()
    await settle()
    expect(root.querySelector('[data-error]').textContent).toContain('down')
    expect(root.querySelector('[data-action]').disabled).toBe(true)
  })
})
