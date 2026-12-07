import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, ref } from 'vue'

globalThis.__ = (text) => text

vi.mock('@/components/Controls/TextEditorControl.vue', () => ({
  default: {
    props: ['value', 'toolbar', 'editorClass', 'disabled'],
    emits: ['change'],
    render() {
      if (globalThis.__editorThrows) throw new Error('editor extension missing')
      return h('div', {
        'data-editor': '',
        'data-class': this.editorClass,
        'data-toolbar': String((this.toolbar || []).length),
      })
    },
  },
}))
vi.mock('@/components/editor/config', () => ({
  compactToolbar: ['b', 'i', 's', 'l', 'c'],
}))
vi.mock('@/components/Icon.vue', () => ({ default: { render: () => h('i') } }))

import ChecklistControl from '@/components/Controls/ChecklistControl.vue'

let mounted = []
function mountControl(items, extra = {}) {
  const value = ref(items)
  const changes = []
  const root = document.createElement('div')
  document.body.appendChild(root)
  const app = createApp({
    setup: () => () =>
      h(ChecklistControl, {
        items: value.value,
        ...extra,
        onChange: (next) => {
          changes.push(next)
          value.value = next
        },
      }),
  })
  app.config.globalProperties.__ = (text) => text
  app.component('Button', {
    inheritAttrs: false,
    template: '<button v-bind="$attrs" type="button"></button>',
  })
  app.mount(root)
  mounted.push({ app, root })
  return { root, changes, value }
}
afterEach(() => {
  globalThis.__editorThrows = false
  mounted.forEach(({ app, root }) => {
    app.unmount()
    root.remove()
  })
  mounted = []
})

const items = () => [
  { key: 'a', label: 'A very long item label '.repeat(8), checked: false },
  {
    key: 'b',
    label: 'Automatic',
    checked: true,
    disabled: true,
    icon: 'lucide-zap',
    iconTooltip: 'Automatic',
  },
  { key: 'c', label: 'Has note', note: '<p>hello</p>' },
]

describe('ChecklistControl', () => {
  it('draws a row per item with a wrapping label and an icon badge for the item that has one', () => {
    const { root } = mountControl(items())
    expect(root.querySelectorAll('[data-checklist-item]')).toHaveLength(3)
    expect(root.querySelectorAll('[data-checklist-badge]')).toHaveLength(1)
    const label = root.querySelector('[data-checklist-item] span.min-w-0')
    expect(label.className).toContain('break-words')
  })

  it('builds no editor until a row is opened (lazy), then one for that row only', async () => {
    const { root } = mountControl(items())
    expect(root.querySelectorAll('[data-editor]')).toHaveLength(0)
    root.querySelector('[data-checklist-item] button').click()
    await nextTick()
    const editors = root.querySelectorAll('[data-editor]')
    expect(editors).toHaveLength(1)
    // compact toolbar and a 3 line minimum
    expect(editors[0].getAttribute('data-toolbar')).toBe('5')
    expect(editors[0].getAttribute('data-class')).toContain('min-h-[4.5rem]')
  })

  it('keeps an opened editor built but hidden when the row is closed again', async () => {
    const { root } = mountControl(items())
    const button = root.querySelector('[data-checklist-item] button')
    button.click()
    await nextTick()
    button.click()
    await nextTick()
    const note = root.querySelector('[data-checklist-note]')
    expect(note).not.toBeNull()
    expect(note.style.display).toBe('none')
  })

  it('marks the row that has a note with a dot', () => {
    const { root } = mountControl(items())
    expect(root.querySelectorAll('[data-checklist-note-dot]')).toHaveLength(1)
  })

  it('hides the note button of an item with noteEnabled false', () => {
    const { root } = mountControl([
      { key: 'x', label: 'X', noteEnabled: false },
    ])
    expect(root.querySelectorAll('[data-checklist-item] button')).toHaveLength(
      0,
    )
  })

  it('emits a new array when an item is ticked', async () => {
    const { root, changes } = mountControl(items())
    const box = root.querySelector(
      '[data-checklist-item] [role="checkbox"], [data-checklist-item] input[type="checkbox"]',
    )
    box.click()
    await nextTick()
    expect(changes).toHaveLength(1)
    expect(changes[0][0].checked).toBe(true)
    expect(changes[0][1].key).toBe('b')
  })

  it('draws nothing for a missing or broken value', () => {
    for (const value of [undefined, null, 'x', [null, 3, {}]]) {
      const { root } = mountControl(value)
      expect(root.querySelectorAll('[data-checklist-item]')).toHaveLength(0)
    }
  })

  it('falls back to a plain text box when the note editor cannot start', async () => {
    globalThis.__editorThrows = true
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const { root } = mountControl(items())
    root.querySelector('[data-checklist-item] button').click()
    await nextTick()
    await nextTick()
    expect(root.querySelector('[data-editor]')).toBeNull()
    expect(root.querySelector('[data-checklist-note] textarea')).not.toBeNull()
    expect(warn).toHaveBeenCalled()
    warn.mockRestore()
  })
})
