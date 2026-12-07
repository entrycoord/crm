import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, ref } from 'vue'

// The framework's builder and Meta loader are replaced; what is checked is what the wrapper hands them.
const framework = vi.hoisted(() => ({
  meta: null,
  seen: [],
  emitters: [],
  failBuild: false,
}))
vi.mock('@framework/ui/components/ConditionBuilder', () => ({
  ConditionBuilder: {
    props: ['modelValue', 'doctype', 'fields', 'maxDepth', 'bordered'],
    emits: ['update:modelValue'],
    setup(props, { emit }) {
      framework.emitters.push(emit)
      return () => {
        framework.seen.push({ ...props })
        return h('div', { 'data-testid': 'builder' })
      }
    },
  },
}))
vi.mock('@framework/ui/composables/useDoctypeMeta', () => ({
  useDoctypeMeta: () => ({ meta: framework.meta }),
}))
vi.mock('@framework/ui/components/Filter/getFilterableFields', () => ({
  getFilterableFields: (fields, doctype) => {
    if (framework.failBuild) throw new Error('framework changed')
    return [
      { label: 'Name', fieldname: 'name', fieldtype: 'Link', options: doctype },
      ...fields.map((f) => ({
        label: f.label,
        fieldname: f.fieldname,
        fieldtype: f.fieldtype,
      })),
    ]
  },
}))

import WorkflowConditionBuilder from '../../src/components/Settings/WorkflowAutomations/WorkflowConditionBuilder.vue'

const realUnderscore = globalThis.__
afterEach(() => {
  globalThis.__ = realUnderscore
  framework.seen.length = 0
  framework.emitters.length = 0
})

function mountBuilder(props = {}, onUpdate = () => {}) {
  const app = createApp({
    render: () =>
      h(WorkflowConditionBuilder, {
        modelValue: { conditions: [] },
        doctype: 'CRM Lead',
        'onUpdate:modelValue': onUpdate,
        ...props,
      }),
  })
  app.mount(document.createElement('div'))
  return app
}
const latest = () => framework.seen[framework.seen.length - 1]

describe('WorkflowConditionBuilder', () => {
  it('hands the builder the field list with translated labels once the Meta is in', () => {
    globalThis.__ = (text) => `HU(${text})`
    framework.meta = ref({
      fields: [
        { label: 'Primary email', fieldname: 'email', fieldtype: 'Data' },
      ],
    })
    mountBuilder()
    expect(latest().fields.map((f) => f.label)).toEqual([
      'HU(Name)',
      'HU(Primary email)',
    ])
    expect(latest().fields.map((f) => f.fieldname)).toEqual(['name', 'email'])
  })

  it('lets the builder load the Meta itself while it is missing or failed', () => {
    framework.meta = ref(null)
    mountBuilder()
    expect(latest().fields).toBeUndefined()
    expect(latest().doctype).toBe('CRM Lead')
  })

  it('switches to the translated list when the Meta arrives, keeping the conditions', async () => {
    globalThis.__ = (text) => `HU(${text})`
    framework.meta = ref(null)
    const modelValue = {
      conditions: [{ fieldname: 'email', operator: 'equals', value: 'a@b.c' }],
    }
    mountBuilder({ modelValue })
    expect(latest().fields).toBeUndefined()
    framework.meta.value = {
      fields: [
        { label: 'Primary email', fieldname: 'email', fieldtype: 'Data' },
      ],
    }
    await nextTick()
    expect(latest().fields.map((f) => f.label)).toContain('HU(Primary email)')
    expect(latest().modelValue).toEqual(modelValue)
  })

  it('falls back to the builder own loading when no list can be built', () => {
    framework.meta = ref({ fields: null })
    framework.failBuild = true
    mountBuilder()
    framework.failBuild = false
    expect(latest().fields).toBeUndefined()
  })

  it('does not look the Meta up without a DocType and still renders', () => {
    framework.meta = ref({ fields: [] })
    mountBuilder({ doctype: '' })
    expect(latest().fields).toBeUndefined()
    expect(latest().doctype).toBe('')
  })

  it('passes tree changes up unchanged', () => {
    framework.meta = ref(null)
    const onUpdate = vi.fn()
    mountBuilder({}, onUpdate)
    framework.emitters[0]('update:modelValue', { conditions: [1] })
    expect(onUpdate).toHaveBeenCalledWith({ conditions: [1] })
  })
})
