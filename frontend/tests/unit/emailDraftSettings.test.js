import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'

// Settings > Email > Drafts (components/Settings/EmailDraftSettings.vue): reads the FCRM Settings fields, shows the
// defaults when a field is missing or the read fails, picks roles and users from lists, checks the warning period and
// saves only what is on the page.

globalThis.__ = (text, replace = []) =>
  String(text).replace(/\{(\d+)\}/g, (_, i) => replace[i] ?? '')

const toast = { success: vi.fn(), error: vi.fn() }
const call = vi.fn()
vi.mock('frappe-ui', () => ({
  call: (...args) => call(...args),
  toast,
  Badge: {
    props: ['label'],
    render() {
      return h('span', { 'data-badge': this.label })
    },
  },
  Button: {
    props: ['label', 'icon', 'iconLeft'],
    emits: ['click'],
    render() {
      return h(
        'button',
        {
          'data-label': this.label,
          'data-icon': this.icon || this.iconLeft,
          onClick: () => this.$emit('click'),
        },
        this.label,
      )
    },
  },
  ErrorMessage: {
    props: ['message'],
    render() {
      return h('p', { 'data-error': this.message })
    },
  },
  FormControl: {
    props: ['modelValue', 'type', 'options'],
    emits: ['update:modelValue'],
    render() {
      return h('input', {
        'data-control': this.type,
        value: this.modelValue,
        onInput: (e) => this.$emit('update:modelValue', e.target.value),
      })
    },
  },
  LoadingIndicator: { render: () => h('i') },
  Select: {
    props: ['modelValue', 'options'],
    render() {
      return h('select', { 'data-control': 'select' })
    },
  },
  MultiSelect: {
    props: ['modelValue', 'options', 'label'],
    render() {
      return h('div', {
        'data-multi': this.label,
        'data-options': JSON.stringify(this.options),
        'data-value': JSON.stringify(this.modelValue),
      })
    },
  },
  Switch: {
    props: ['modelValue'],
    emits: ['update:modelValue'],
    render() {
      return h('input', {
        type: 'checkbox',
        'data-switch': '',
        checked: this.modelValue,
        onChange: (e) => this.$emit('update:modelValue', e.target.checked),
      })
    },
  },
}))
vi.mock('~icons/lucide/triangle-alert', () => ({
  default: { render: () => h('i') },
}))
const reloadConfig = vi.fn()
vi.mock('@/email-drafts/useEmailDraftConfig', () => ({
  reloadEmailDraftConfig: reloadConfig,
}))
const settingsReload = vi.fn()
vi.mock('@/stores/settings', () => ({
  getSettings: () => ({ _settings: { reload: settingsReload } }),
}))

const { default: EmailDraftSettings } =
  await import('@/components/Settings/EmailDraftSettings.vue')
const { disableSettingModalOutsideClick } =
  await import('@/composables/settings')

let host
let app

async function mount() {
  host = document.createElement('div')
  document.body.appendChild(host)
  app = createApp({ render: () => h(EmailDraftSettings) })
  app.config.globalProperties.__ = globalThis.__
  app.mount(host)
  await flush()
  return host
}

async function flush() {
  for (let i = 0; i < 6; i++) {
    await Promise.resolve()
    await nextTick()
  }
}

const SETTINGS = {
  enable_email_drafts: 1,
  email_draft_autosave: 1,
  email_draft_autosave_seconds: '10',
  email_draft_retention_days: 60,
  email_draft_expiry_warning_days: 7,
  email_draft_notify_roles: [{ role: 'Sales Manager' }, { role: 'Old Role' }],
  email_draft_notify_users: [{ user: 'boss@example.com' }],
}
const CHOICES = {
  roles: ['Sales Manager', 'Sales User'],
  users: [{ name: 'boss@example.com', full_name: 'Big Boss' }],
}

function answer({ settings = SETTINGS, choices = CHOICES, saved } = {}) {
  call.mockImplementation(async (method, args) => {
    if (method === 'frappe.client.get') {
      if (settings instanceof Error) throw settings
      return settings
    }
    if (method === 'crm.api.email_draft.get_notify_choices') {
      if (choices instanceof Error) throw choices
      return choices
    }
    if (method === 'frappe.client.set_value')
      return saved ?? { ...settings, ...args.fieldname }
    if (method === 'crm.api.email_draft.preview_cleanup') {
      return {
        enabled: true,
        to_delete: [{ name: 'a' }],
        warned: [{ name: 'b' }, { name: 'c' }],
      }
    }
    throw new Error(`unexpected call ${method}`)
  })
}

const field = (root, selector) => root.querySelector(selector)
const button = (root, label) =>
  root.querySelector(`button[data-label="${label}"]`)
const setNumber = async (root, index, value) => {
  const inputs = [...root.querySelectorAll('input[data-control="number"]')]
  inputs[index].value = value
  inputs[index].dispatchEvent(new Event('input'))
  await flush()
}

beforeEach(() => {
  vi.clearAllMocks()
  disableSettingModalOutsideClick.value = false
})

afterEach(() => {
  app?.unmount()
  host?.remove()
})

describe('Settings > Email > Drafts', () => {
  it('shows the saved values, with roles and users as lists to pick from', async () => {
    answer()
    const root = await mount()
    expect(field(root, '[data-testid="email-draft-settings"]')).not.toBeNull()
    const roles = JSON.parse(
      field(root, '[data-multi="Roles"]').dataset.options,
    )
    // a saved role that no list offers any more keeps a row of its own, so it can be removed
    expect(roles.map((r) => r.value)).toEqual([
      'Old Role',
      'Sales Manager',
      'Sales User',
    ])
    const users = JSON.parse(
      field(root, '[data-multi="Users"]').dataset.options,
    )
    expect(users).toEqual([
      { label: 'Big Boss (boss@example.com)', value: 'boss@example.com' },
    ])
    expect(
      JSON.parse(field(root, '[data-multi="Roles"]').dataset.value),
    ).toEqual(['Sales Manager', 'Old Role'])
    // nothing to save until something changes
    expect(button(root, 'Update')).toBeNull()
  })

  it('off by default: a missing setting shows its default and the options stay hidden', async () => {
    answer({ settings: {} })
    const root = await mount()
    expect(field(root, '[data-switch]').checked).toBe(false)
    expect(field(root, '[data-multi="Roles"]')).toBeNull()
    expect(button(root, 'Preview cleanup')).toBeNull()
    // switching on shows the defaults of the other settings
    field(root, '[data-switch]').checked = true
    field(root, '[data-switch]').dispatchEvent(new Event('change'))
    await flush()
    expect(button(root, 'Update')).not.toBeNull()
    expect(field(root, '[data-badge="Not Saved"]')).not.toBeNull()
    const numbers = [
      ...root.querySelectorAll('input[data-control="number"]'),
    ].map((i) => i.value)
    expect(numbers).toEqual(['90', '14'])
  })

  it('a failed read never leaves a blank page: the defaults and a notice show, nothing is written by itself', async () => {
    answer({ settings: new Error('denied') })
    const root = await mount()
    expect(root.textContent).toContain('could not be read')
    expect(field(root, '[data-switch]')).not.toBeNull()
    expect(button(root, 'Update')).toBeNull()
    expect(call.mock.calls.some(([m]) => m === 'frappe.client.set_value')).toBe(
      false,
    )
  })

  it('without the lists to pick from the page still works with what is saved', async () => {
    answer({ choices: new Error('denied') })
    const root = await mount()
    const roles = JSON.parse(
      field(root, '[data-multi="Roles"]').dataset.options,
    )
    expect(roles.map((r) => r.value).sort()).toEqual([
      'Old Role',
      'Sales Manager',
    ])
  })

  it('a warning period that is not shorter than the retention is refused before anything is saved', async () => {
    answer()
    const root = await mount()
    await setNumber(root, 1, '60')
    expect(field(root, '[data-error]').dataset.error).toContain(
      'shorter than the time drafts are kept',
    )
    button(root, 'Update').click()
    await flush()
    expect(toast.error).toHaveBeenCalled()
    expect(call.mock.calls.some(([m]) => m === 'frappe.client.set_value')).toBe(
      false,
    )
  })

  it('saves the fields of the page, tells the email boxes and clears the dirty mark', async () => {
    answer()
    const root = await mount()
    await setNumber(root, 0, '120')
    expect(disableSettingModalOutsideClick.value).toBe(true)
    button(root, 'Update').click()
    await flush()
    const [, args] = call.mock.calls.find(
      ([m]) => m === 'frappe.client.set_value',
    )
    expect(args.doctype).toBe('FCRM Settings')
    expect(args.fieldname).toEqual({
      enable_email_drafts: 1,
      email_draft_autosave: 1,
      email_draft_autosave_seconds: '10',
      email_draft_retention_days: 120,
      email_draft_expiry_warning_days: 7,
      email_draft_notify_roles: [
        { role: 'Sales Manager' },
        { role: 'Old Role' },
      ],
      email_draft_notify_users: [{ user: 'boss@example.com' }],
    })
    expect(toast.success).toHaveBeenCalled()
    expect(reloadConfig).toHaveBeenCalledTimes(1)
    expect(settingsReload).toHaveBeenCalledTimes(1)
    expect(button(root, 'Update')).toBeNull()
    expect(disableSettingModalOutsideClick.value).toBe(false)
  })

  it('a refused save says why and keeps the changes', async () => {
    answer()
    const root = await mount()
    await setNumber(root, 0, '120')
    call.mockImplementation(async (method) => {
      if (method === 'frappe.client.set_value')
        throw { messages: ['Not permitted'] }
      return {}
    })
    button(root, 'Update').click()
    await flush()
    expect(toast.error).toHaveBeenCalledWith('Not permitted')
    expect(button(root, 'Update')).not.toBeNull()
    expect(reloadConfig).not.toHaveBeenCalled()
  })

  it('the preview of the cleanup writes nothing and says what it found', async () => {
    answer()
    const root = await mount()
    button(root, 'Preview cleanup').click()
    await flush()
    expect(
      field(root, '[data-testid="email-draft-preview"]').textContent,
    ).toContain('Would delete 1 and warn about 2.')
    expect(call.mock.calls.some(([m]) => m === 'frappe.client.set_value')).toBe(
      false,
    )
  })

  it('every button has an icon', async () => {
    answer()
    const root = await mount()
    await setNumber(root, 0, '120')
    for (const el of root.querySelectorAll('button'))
      expect(el.dataset.icon).toBeTruthy()
  })
})
