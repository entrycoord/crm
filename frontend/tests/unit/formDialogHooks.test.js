import { describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'

// Dialog stand-in: renders the slot and lets a test dismiss it the way X / Escape / outside do
const dismissers = []
// the CRM registers Button globally (main.js); a plain button is enough here
const ButtonStub = {
  props: ['label', 'disabled', 'iconLeft', 'icon'],
  emits: ['click'],
  render() {
    return h(
      'button',
      { disabled: this.disabled, onClick: (e) => this.$emit('click', e) },
      this.label,
    )
  },
}
vi.mock('frappe-ui', () => ({
  Dialog: {
    props: ['open'],
    emits: ['update:open'],
    setup(props, { emit, slots }) {
      dismissers.push(() => emit('update:open', false))
      return () =>
        props.open ? h('div', { 'data-dialog': '' }, slots.default?.()) : null
    },
  },
  ErrorMessage: {
    props: ['message'],
    render() {
      return h('p', { 'data-error': '' }, this.message)
    },
  },
  createResource: () => ({}),
}))
vi.mock('@/stores/meta', () => ({ getMeta: () => ({}) }))
// the data object the field controls would edit; a test types into it
let typedInto = null
vi.mock('@/components/FieldLayout/FieldLayout.vue', () => ({
  default: {
    props: ['tabs', 'data'],
    render() {
      typedInto = this.data
      return h(
        'div',
        { 'data-fields': '' },
        JSON.stringify(
          this.tabs?.[0]?.sections?.[0]?.columns?.[0]?.fields?.map(
            (f) => f.fieldname,
          ),
        ),
      )
    },
  },
}))
vi.mock('@/utils/spriteIcon', () => ({ spriteIcon: (name) => name }))

import FieldLayoutDialog from '@/components/Modals/FieldLayoutDialog.vue'

const FIELDS = [{ fieldname: 'note', fieldtype: 'Data', label: 'Note' }]

function open(options = {}) {
  const root = document.createElement('div')
  document.body.appendChild(root)
  const resolved = vi.fn()
  let handle = null
  let layout = null
  const app = createApp({
    setup: () => () =>
      h(FieldLayoutDialog, {
        title: 'Check',
        fields: FIELDS,
        defaults: { note: '' },
        ...options,
        onOpen: (dialog) => {
          handle = dialog
          options.onOpen?.(dialog)
        },
        onResolve: resolved,
        ref: (instance) => (layout = instance),
      }),
  })
  app.config.globalProperties.__ = (text) => text
  app.component('Button', ButtonStub)
  app.mount(root)
  return {
    root,
    resolved,
    layout: () => layout,
    handle: () => handle,
    buttons: () => [...root.querySelectorAll('button')],
    button: (label) =>
      [...root.querySelectorAll('button')].find((b) => b.textContent === label),
    dismiss: () => dismissers.at(-1)(),
    close: () => app.unmount(),
  }
}

const settle = async () => {
  for (let i = 0; i < 5; i++) await nextTick()
  await new Promise((r) => setTimeout(r, 0))
}

describe('confirmClose', () => {
  it('without the hook X / Escape / outside close the dialog as before (resolve null)', async () => {
    const d = open()
    d.dismiss()
    await settle()
    expect(d.resolved).toHaveBeenCalledWith(null)
    d.close()
  })

  it('false keeps the dialog open and resolves nothing', async () => {
    const confirmClose = vi.fn(() => false)
    const d = open({ confirmClose })
    d.dismiss()
    await settle()
    expect(confirmClose).toHaveBeenCalledOnce()
    expect(d.resolved).not.toHaveBeenCalled()
    expect(d.root.querySelector('[data-dialog]')).not.toBeNull()
    d.close()
  })

  it('a promise of false keeps it open, a promise of true lets it close; the hook sees the typed data', async () => {
    let answer = false
    const seen = []
    const d = open({
      confirmClose: async (data) => {
        seen.push(data)
        return answer
      },
    })
    d.handle().setValues({ note: 'typed' })
    d.dismiss()
    await settle()
    expect(d.resolved).not.toHaveBeenCalled()
    answer = true
    d.dismiss()
    await settle()
    expect(d.resolved).toHaveBeenCalledWith(null)
    expect(seen[0]).toEqual({ note: 'typed' })
    d.close()
  })

  it('the Cancel button asks as well', async () => {
    const confirmClose = vi.fn(() => false)
    const d = open({ confirmClose, cancelLabel: 'Cancel' })
    d.button('Cancel').click()
    await settle()
    expect(confirmClose).toHaveBeenCalledOnce()
    expect(d.resolved).not.toHaveBeenCalled()
    d.close()
  })

  it('a hook that throws never traps the user: the dialog closes and warns', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const d = open({
      confirmClose: () => {
        throw new Error('broken script')
      },
    })
    d.dismiss()
    await settle()
    expect(d.resolved).toHaveBeenCalledWith(null)
    expect(warn).toHaveBeenCalled()
    warn.mockRestore()
    d.close()
  })

  it('a close() from an action is deliberate and is not asked about', async () => {
    const confirmClose = vi.fn(() => false)
    const d = open({
      confirmClose,
      actions: [{ label: 'Done', onClick: ({ close }) => close({ ok: 1 }) }],
    })
    d.button('Done').click()
    await settle()
    expect(confirmClose).not.toHaveBeenCalled()
    expect(d.resolved).toHaveBeenCalledWith({ ok: 1 })
    d.close()
  })

  it('a second dismissal while the question is open is ignored', async () => {
    const confirmClose = vi.fn(
      () => new Promise((resolve) => setTimeout(() => resolve(false), 10)),
    )
    const d = open({ confirmClose })
    d.dismiss()
    d.dismiss()
    await new Promise((resolve) => setTimeout(resolve, 30))
    expect(confirmClose).toHaveBeenCalledOnce()
    d.close()
  })
})

describe('reactive disabled', () => {
  it('a disabled function follows the typed data and the handle values', async () => {
    const d = open({
      actions: [
        { label: 'Save', disabled: (data) => !data.note },
        { label: 'Static', disabled: true },
      ],
    })
    await settle()
    expect(d.button('Save').disabled).toBe(true)
    expect(d.button('Static').disabled).toBe(true)
    d.handle().setValues({ note: 'x' })
    await settle()
    expect(d.button('Save').disabled).toBe(false)
    d.handle().setValues({ note: '' })
    await settle()
    expect(d.button('Save').disabled).toBe(true)
    d.close()
  })

  it('a disabled function that throws leaves the button enabled and warns', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const d = open({
      actions: [
        {
          label: 'Save',
          disabled: () => {
            throw new Error('x')
          },
        },
      ],
    })
    await settle()
    expect(d.button('Save').disabled).toBe(false)
    expect(warn).toHaveBeenCalled()
    warn.mockRestore()
    d.close()
  })
})

describe('the dialog handle', () => {
  it('onOpen gets the handle once; getData / setValues / setError work', async () => {
    const onOpen = vi.fn()
    const d = open({ onOpen })
    await settle()
    expect(onOpen).toHaveBeenCalledOnce()
    d.handle().setValues({ note: 'a', extra: 2 })
    expect(d.handle().getData()).toEqual({ note: 'a', extra: 2 })
    d.handle().setError('Something is wrong')
    await settle()
    expect(d.root.querySelector('[data-error]').textContent).toBe(
      'Something is wrong',
    )
    d.handle().setError('')
    await settle()
    expect(d.root.querySelector('[data-error]').textContent).toBe('')
    d.close()
  })

  it('update() replaces title, fields and actions, keeps the typed values, ignores other keys', async () => {
    const d = open({ actions: [{ label: 'Old' }] })
    d.handle().setValues({ note: 'kept' })
    d.handle().update({
      title: 'New title',
      fields: [{ fieldname: 'other', fieldtype: 'Data', label: 'Other' }],
      actions: [{ label: 'Fresh' }],
      defaults: { note: 'ignored' },
      onSubmit: () => {},
    })
    await settle()
    expect(d.root.querySelector('h3').textContent).toBe('New title')
    expect(d.root.querySelector('[data-fields]').textContent).toBe('["other"]')
    expect(d.button('Old')).toBeUndefined()
    expect(d.button('Fresh')).toBeTruthy()
    expect(d.handle().getData()).toEqual({ note: 'kept' })
    d.close()
  })

  it('an action receives the handle and can close through it', async () => {
    const d = open({
      actions: [
        {
          label: 'Go',
          onClick: ({ dialog }) => dialog.close({ via: 'handle' }),
        },
      ],
    })
    d.button('Go').click()
    await settle()
    expect(d.resolved).toHaveBeenCalledWith({ via: 'handle' })
    d.close()
  })

  it('a failing onOpen does not break the dialog', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const d = open({
      onOpen: () => {
        throw new Error('boom')
      },
    })
    await settle()
    expect(d.root.querySelector('[data-dialog]')).not.toBeNull()
    expect(warn).toHaveBeenCalled()
    warn.mockRestore()
    d.close()
  })
})

describe('field change callbacks', () => {
  const fields = [
    { fieldname: 'note', fieldtype: 'Data', label: 'Note' },
    { fieldname: 'size', fieldtype: 'Data', label: 'Size' },
  ]

  it('onChange gets every field the user changed, with value, previous value and data', async () => {
    const onChange = vi.fn()
    const d = open({ onChange, fields, defaults: { note: '', size: 'S' } })
    typedInto.note = 'hello'
    await settle()
    expect(onChange).toHaveBeenCalledOnce()
    expect(onChange.mock.calls[0][0]).toMatchObject({
      fieldname: 'note',
      value: 'hello',
      previous: '',
      data: { note: 'hello', size: 'S' },
    })
    expect(onChange.mock.calls[0][0].dialog).toBe(d.handle())
    d.close()
  })

  it('a field may carry its own onChange', async () => {
    const own = vi.fn()
    const other = vi.fn()
    const d = open({
      fields: [
        { fieldname: 'note', fieldtype: 'Data', onChange: own },
        { fieldname: 'size', fieldtype: 'Data', onChange: other },
      ],
      defaults: { note: '', size: '' },
    })
    typedInto.size = 'L'
    await settle()
    expect(other).toHaveBeenCalledOnce()
    expect(own).not.toHaveBeenCalled()
    d.close()
  })

  it('values the script sets through the handle are not user changes (no loop)', async () => {
    const onChange = vi.fn(({ fieldname, dialog }) => {
      if (fieldname === 'note') dialog.setValues({ size: 'XL' })
    })
    const d = open({ onChange, fields, defaults: { note: '', size: 'S' } })
    typedInto.note = 'a'
    await settle()
    expect(onChange).toHaveBeenCalledOnce()
    expect(d.handle().getData()).toEqual({ note: 'a', size: 'XL' })
    d.close()
  })

  it('a callback that throws or rejects is a warning; the dialog and the other callbacks go on', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const own = vi.fn()
    const d = open({
      onChange: () => {
        throw new Error('first')
      },
      fields: [{ fieldname: 'note', fieldtype: 'Data', onChange: own }],
      defaults: { note: '' },
    })
    typedInto.note = 'x'
    await settle()
    expect(own).toHaveBeenCalledOnce()
    expect(warn).toHaveBeenCalled()
    expect(d.root.querySelector('[data-dialog]')).not.toBeNull()
    warn.mockRestore()
    d.close()
  })

  it('an array value counts as changed only when its content changed', async () => {
    const onChange = vi.fn()
    const d = open({
      onChange,
      fields: [{ fieldname: 'checks', fieldtype: 'Checklist' }],
      defaults: { checks: [{ key: 'a', checked: 0 }] },
    })
    typedInto.checks = [{ key: 'a', checked: 0 }]
    await settle()
    expect(onChange).not.toHaveBeenCalled()
    typedInto.checks = [{ key: 'a', checked: 1 }]
    await settle()
    expect(onChange).toHaveBeenCalledOnce()
    d.close()
  })
})
