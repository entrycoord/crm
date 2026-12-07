import { describe, expect, it, vi } from 'vitest'
import {
  normalizeSettingsPage,
  readSettingsPages,
} from '@/extensions/settingsPages'

const valid = (overrides = {}) => ({
  key: 'status-checks',
  label: 'Ellenőrzések',
  icon: 'lucide-list-checks',
  group: 'automation',
  bundle_url: '/assets/platform_customize/crm_pages/status_checks.js',
  ...overrides,
})

describe('normalizeSettingsPage', () => {
  it('normalises a valid descriptor', () => {
    expect(normalizeSettingsPage(valid({ css_url: '/assets/x.css' }))).toEqual({
      page: {
        key: 'status-checks',
        label: 'Ellenőrzések',
        icon: 'list-checks',
        group: 'automation',
        bundleUrl: '/assets/platform_customize/crm_pages/status_checks.js',
        cssUrl: '/assets/x.css',
        contract: 1,
      },
    })
  })

  it('falls back to the default icon and group', () => {
    const { page } = normalizeSettingsPage(
      valid({ icon: 'No Icon!', group: 'x' }),
    )
    expect(page.icon).toBe('puzzle')
    expect(page.group).toBe('customization')
  })

  it.each([
    ['no object', 'x'],
    ['no key', valid({ key: undefined })],
    ['bad key', valid({ key: 'has space' })],
    ['no label', valid({ label: '  ' })],
    ['no bundle', valid({ bundle_url: undefined })],
    ['protocol-relative bundle', valid({ bundle_url: '//evil.example/x.js' })],
    ['javascript bundle', valid({ bundle_url: 'javascript:alert(1)' })],
    ['bad contract', valid({ contract: 0 })],
    ['float contract', valid({ contract: 1.5 })],
  ])('rejects %s', (_, raw) => {
    expect(normalizeSettingsPage(raw).error).toBeTruthy()
  })

  it('drops only a bad stylesheet', () => {
    const { page } = normalizeSettingsPage(valid({ css_url: 'javascript:1' }))
    expect(page.cssUrl).toBe('')
  })
})

describe('readSettingsPages', () => {
  it('is empty when nothing is registered (stock Settings dialog)', () => {
    expect(readSettingsPages([], undefined)).toEqual([])
    expect(readSettingsPages([], null)).toEqual([])
    expect(readSettingsPages([], 'not a list')).toEqual([])
  })

  it('skips broken, duplicate and built-in-colliding pages, keeps the rest', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const pages = readSettingsPages(
      ['Profile'],
      [
        valid({ key: 'one' }),
        { nonsense: true },
        valid({ key: 'one', label: 'Again' }),
        valid({ key: 'Profile' }),
        valid({ key: 'two' }),
      ],
    )
    expect(pages.map((p) => p.key)).toEqual(['one', 'two'])
    expect(warn).toHaveBeenCalledTimes(3)
    warn.mockRestore()
  })
})
