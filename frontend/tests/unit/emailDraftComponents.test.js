import { afterEach, describe, expect, it, vi } from 'vitest'
import { createApp, h, nextTick, ref } from 'vue'

// The small pieces of the email draft interface: the card (with the expiry notice and its keep button), the notice
// bar of the email box and the save state icon. The frappe-ui controls are replaced by plain elements.

globalThis.__ = (text, replace = []) =>
  String(text).replace(/\{(\d+)\}/g, (_, i) => replace[i] ?? '')

vi.mock('frappe-ui', () => ({
  Button: {
    props: ['icon', 'iconLeft', 'label', 'ariaLabel'],
    emits: ['click'],
    render() {
      return h(
        'button',
        {
          'data-icon': this.icon || this.iconLeft,
          'data-label': this.label,
          onClick: (event) => this.$emit('click', event),
        },
        this.label,
      )
    },
  },
  Tooltip: {
    props: ['text'],
    render() {
      return h('span', { 'data-tooltip': this.text }, this.$slots.default?.())
    },
  },
  LoadingIndicator: { render: () => h('i', { 'data-loading': '' }) },
  dayjs: (value) => ({ format: () => String(value) }),
  dayjsLocal: (value) => ({ format: () => String(value) }),
}))
vi.mock('@/utils', () => ({ timeAgo: () => '2 hours ago' }))
vi.mock('@/utils/dateTime', () => ({
  formatUserDateTime: () => '2026-12-08 10:00',
}))
vi.mock('@/email-drafts/emailDraftApi', () => ({}))

const { default: EmailDraftCard } =
  await import('@/email-drafts/EmailDraftCard.vue')
const { default: EmailDraftBar } =
  await import('@/email-drafts/EmailDraftBar.vue')
const { default: EmailDraftStatus } =
  await import('@/email-drafts/EmailDraftStatus.vue')

let host
let app

function mount(component, props = {}) {
  host = document.createElement('div')
  document.body.appendChild(host)
  app = createApp({ render: () => h(component, props) })
  app.config.globalProperties.__ = globalThis.__
  app.mount(host)
  return host
}

afterEach(() => {
  app?.unmount()
  host?.remove()
})

const item = (extra = {}) => ({
  name: 'D1',
  reference_doctype: 'CRM Lead',
  reference_name: 'L-1',
  related: false,
  subject: 'Re: Offer',
  snippet: 'Dear customer',
  to_first: 'a@b.c',
  to_count: 3,
  cc_count: 1,
  bcc_count: 0,
  attachment_count: 2,
  saved_by: 'Auto',
  modified: '2026-12-08 09:00:00',
  expires_on: null,
  expiring_soon: false,
  ...extra,
})

function inDays(days) {
  const date = new Date()
  date.setDate(date.getDate() + days)
  const pad = (n) => String(n).padStart(2, '0')
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`
}

describe('EmailDraftCard', () => {
  it('shows the first recipient with the rest counted, the subject, the snippet and the attachments', () => {
    const root = mount(EmailDraftCard, { item: item() })
    expect(root.textContent).toContain('a@b.c')
    expect(root.textContent).toContain('+2')
    expect(root.textContent).toContain('Re: Offer')
    expect(root.textContent).toContain('Dear customer')
    expect(root.textContent).toContain('2 hours ago')
    expect(root.querySelector('[data-testid="email-draft-expiry"]')).toBeNull()
  })

  it('every button has an icon and a name, and a click on delete does not open the draft', async () => {
    const opened = vi.fn()
    const deleted = vi.fn()
    const root = mount(EmailDraftCard, {
      item: item(),
      onOpen: opened,
      onDelete: deleted,
    })
    const buttons = [...root.querySelectorAll('button')]
    expect(buttons.length).toBeGreaterThan(0)
    for (const button of buttons) expect(button.dataset.icon).toBeTruthy()
    root.querySelector('button[data-icon="lucide-trash-2"]').click()
    await nextTick()
    expect(deleted).toHaveBeenCalledTimes(1)
    expect(opened).not.toHaveBeenCalled()
    root.querySelector('[data-testid="email-draft-card"]').click()
    expect(opened).toHaveBeenCalledTimes(1)
  })

  it('an expiring draft says in how many days and offers a keep button', async () => {
    const kept = vi.fn()
    const root = mount(EmailDraftCard, {
      item: item({ expiring_soon: true, expires_on: inDays(5) }),
      onKeep: kept,
    })
    const notice = root.querySelector('[data-testid="email-draft-expiry"]')
    expect(notice.textContent).toContain('Expires in 5 days')
    notice.querySelector('button[data-icon="lucide-calendar-check"]').click()
    expect(kept).toHaveBeenCalledTimes(1)
  })

  it('says today and tomorrow in words, and nothing when the draft is not close to its end', () => {
    expect(
      mount(EmailDraftCard, {
        item: item({ expiring_soon: true, expires_on: inDays(0) }),
      }).textContent,
    ).toContain('Expires today')
    app.unmount()
    host.remove()
    expect(
      mount(EmailDraftCard, {
        item: item({ expiring_soon: true, expires_on: inDays(1) }),
      }).textContent,
    ).toContain('Expires tomorrow')
    app.unmount()
    host.remove()
    expect(
      mount(EmailDraftCard, {
        item: item({ expiring_soon: false, expires_on: inDays(60) }),
      }).querySelector('[data-testid="email-draft-expiry"]'),
    ).toBeNull()
  })

  it('a draft of the lead is titled on the global list', () => {
    const root = mount(EmailDraftCard, {
      item: item({ title: 'Ann Smith (#L-1)' }),
      titled: true,
    })
    expect(
      root.querySelector('[data-testid="email-draft-record"]').textContent,
    ).toContain('Ann Smith (#L-1)')
  })
})

function draftsApi({
  status = 'idle',
  error = null,
  others = 0,
  name = null,
  active = true,
} = {}) {
  return {
    active: ref(active),
    state: ref({ status, error, name, persistentFailure: false }),
    otherDrafts: ref(others),
    loadServerVersion: vi.fn(),
    saveAsCopy: vi.fn(),
    saveNow: vi.fn(),
  }
}

describe('EmailDraftBar', () => {
  it('is not there when drafts are off, or when there is nothing to say', () => {
    expect(
      mount(EmailDraftBar, {
        drafts: draftsApi({ active: false }),
      }).querySelector('[data-testid="email-draft-bar"]'),
    ).toBeNull()
    app.unmount()
    host.remove()
    expect(
      mount(EmailDraftBar, { drafts: draftsApi() }).querySelector(
        '[data-testid="email-draft-bar"]',
      ),
    ).toBeNull()
  })

  it('a conflict offers both ways out, each with an icon, and nothing is decided for the person', () => {
    const drafts = draftsApi({ status: 'conflict' })
    const root = mount(EmailDraftBar, { drafts })
    expect(root.querySelector('[data-bar="conflict"]')).not.toBeNull()
    const buttons = [...root.querySelectorAll('button')]
    expect(buttons.map((b) => b.dataset.icon)).toEqual([
      'lucide-download',
      'lucide-copy-plus',
    ])
    buttons[0].click()
    expect(drafts.loadServerVersion).toHaveBeenCalledTimes(1)
    expect(drafts.saveAsCopy).not.toHaveBeenCalled()
  })

  it('a vanished draft keeps the text and offers to save it as a new draft', () => {
    const drafts = draftsApi({ status: 'gone' })
    const root = mount(EmailDraftBar, { drafts })
    expect(root.querySelector('[data-bar="gone"]').textContent).toContain(
      'Your text is still here',
    )
    root.querySelector('button').click()
    expect(drafts.saveAsCopy).toHaveBeenCalledTimes(1)
  })

  it('a save that cannot heal by itself says why and offers another try', () => {
    const drafts = draftsApi({
      status: 'error',
      error: {
        kind: 'invalid',
        reason: 'The draft is too large (2 MB at most).',
        retryable: false,
      },
    })
    const root = mount(EmailDraftBar, { drafts })
    expect(root.querySelector('[data-bar="error"]').textContent).toContain(
      'too large',
    )
    expect(root.textContent).toContain('kept in this browser')
    root.querySelector('button').click()
    expect(drafts.saveNow).toHaveBeenCalledTimes(1)
  })

  it('a failure that retries by itself stays quiet until the third one', () => {
    const quiet = draftsApi({
      status: 'error',
      error: { kind: 'offline', reason: '', retryable: true },
    })
    expect(
      mount(EmailDraftBar, { drafts: quiet }).querySelector(
        '[data-testid="email-draft-bar"]',
      ),
    ).toBeNull()
  })

  it('other drafts of the record are offered only while the box is empty', () => {
    const drafts = draftsApi({ others: 2 })
    const opened = vi.fn()
    const root = mount(EmailDraftBar, {
      drafts,
      composerEmpty: true,
      onOpenList: opened,
    })
    expect(root.querySelector('[data-bar="others"]').textContent).toContain(
      'You have 2 drafts on this record.',
    )
    root.querySelector('button').click()
    expect(opened).toHaveBeenCalledTimes(1)
    app.unmount()
    host.remove()
    expect(
      mount(EmailDraftBar, { drafts, composerEmpty: false }).querySelector(
        '[data-testid="email-draft-bar"]',
      ),
    ).toBeNull()
  })
})

describe('EmailDraftStatus', () => {
  const indicator = (kind, label = '', tooltip = '') => ({
    kind,
    label,
    tooltip,
  })

  it('shows nothing when idle, and a state per kind otherwise', () => {
    expect(
      mount(EmailDraftStatus, { indicator: indicator('idle') }).querySelector(
        '[data-testid="email-draft-status"]',
      ),
    ).toBeNull()
    for (const kind of [
      'saved',
      'saving',
      'unsaved',
      'error',
      'conflict',
      'gone',
    ]) {
      app.unmount()
      host.remove()
      const root = mount(EmailDraftStatus, {
        indicator: indicator(kind, 'Saved 10:00', 'tip'),
      })
      expect(
        root.querySelector('[data-testid="email-draft-status"]').dataset.state,
      ).toBe(kind)
    }
  })

  it('a problem is amber, a quiet state is gray, and the reason is in the tooltip', () => {
    const bad = mount(EmailDraftStatus, {
      indicator: indicator('error', 'Not saved', 'There is no connection'),
    })
    expect(
      bad.querySelector('[data-testid="email-draft-status"]').className,
    ).toContain('text-ink-amber-8')
    expect(bad.querySelector('[data-tooltip]').dataset.tooltip).toBe(
      'There is no connection',
    )
    app.unmount()
    host.remove()
    const good = mount(EmailDraftStatus, {
      indicator: indicator('saved', 'Saved 10:00'),
    })
    expect(
      good.querySelector('[data-testid="email-draft-status"]').className,
    ).toContain('text-ink-gray-5')
  })
})
