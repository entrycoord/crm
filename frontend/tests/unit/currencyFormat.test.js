import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { formatCurrency } from '@/utils/numberFormat.js'

// Desk prints money with the Currency document's symbol ("Ft 0,00"); the CRM used to print the
// browser's en-US symbol for the ISO code ("HUF 0,00"). The boot carries the Currency data.
describe('formatCurrency follows the Currency documents', () => {
  beforeEach(() => {
    globalThis.__ = (text) => text
    window.sysdefaults = { number_format: '#.###,##', currency_precision: '2' }
    window.currency_formats = {
      HUF: { symbol: 'Ft', symbol_on_right: 0, number_format: '' },
      SEK: { symbol: 'kr', symbol_on_right: 1, number_format: '' },
      CHF: { symbol: '', symbol_on_right: 0, number_format: "#'###.##" },
    }
  })

  afterEach(() => {
    delete window.currency_formats
    delete window.sysdefaults
    delete globalThis.__
  })

  it('uses the Currency symbol, not the ISO code', () => {
    expect(formatCurrency(0, '', 'HUF')).toBe('Ft 0,00')
    expect(formatCurrency(4260000, '', 'HUF')).toBe('Ft 4.260.000,00')
  })

  it('puts the symbol after the figure when the Currency says so', () => {
    expect(formatCurrency(12.5, '', 'SEK')).toBe('12,50 kr')
  })

  it('falls back to the code when the Currency has no symbol, and takes its number format', () => {
    expect(formatCurrency(1234.5, '', 'CHF')).toBe("CHF 1'234.50")
  })

  it('prints the bare figure when System Settings hides the symbol', () => {
    window.sysdefaults.hide_currency_symbol = 'Yes'
    expect(formatCurrency(5, '', 'HUF')).toBe('5,00')
  })

  it('still resolves a currency the boot does not list', () => {
    expect(formatCurrency(5, '', 'USD')).toBe('$ 5,00')
  })

  it('prints no symbol without a currency', () => {
    expect(formatCurrency(5, '', '')).toBe('5,00')
  })
})
