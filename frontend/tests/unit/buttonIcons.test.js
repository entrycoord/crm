import { describe, expect, it } from 'vitest'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import {
  BUTTON_ICONS,
  FALLBACK_BUTTON_ICON,
  iconForLabel,
  resolveButtonIcon,
} from '@/utils/buttonIcons'

const LUCIDE = join(
  import.meta.dirname,
  '../../node_modules/lucide-static/icons',
)

describe('buttonIcons table', () => {
  it('maps common English labels', () => {
    expect(iconForLabel('Save')).toBe('lucide-save')
    expect(iconForLabel('Cancel')).toBe('lucide-x')
    expect(iconForLabel('Delete')).toBe('lucide-trash-2')
    expect(iconForLabel('Add')).toBe('lucide-plus')
  })

  it('ignores case, spaces, trailing punctuation and {0} placeholders', () => {
    expect(iconForLabel('  save changes… ')).toBe('lucide-save')
    expect(iconForLabel('Add ({0})')).toBe('lucide-plus')
    expect(iconForLabel('Send Invites')).toBe('lucide-send')
  })

  it('gives nothing for an unknown label, a missing label or a non-string', () => {
    expect(iconForLabel('Rotate the moon')).toBe('')
    expect(iconForLabel('')).toBe('')
    expect(iconForLabel(undefined)).toBe('')
    expect(iconForLabel(42)).toBe('')
  })

  it('keeps the author icon, then the table icon, then the fallback', () => {
    expect(resolveButtonIcon('lucide-star', 'Save')).toBe('lucide-star')
    expect(resolveButtonIcon('', 'Save')).toBe('lucide-save')
    expect(resolveButtonIcon(undefined, 'Rotate the moon')).toBe(
      FALLBACK_BUTTON_ICON,
    )
    expect(resolveButtonIcon(null, undefined, 'lucide-list')).toBe(
      'lucide-list',
    )
  })

  it('keeps an unknown author icon name (renders empty, never throws)', () => {
    expect(resolveButtonIcon('lucide-no-such-icon', 'Save')).toBe(
      'lucide-no-such-icon',
    )
  })

  it('every table icon (and the fallback) is a real lucide icon', () => {
    if (!existsSync(LUCIDE)) return
    const names = new Set([
      ...Object.values(BUTTON_ICONS),
      FALLBACK_BUTTON_ICON,
    ])
    const missing = [...names].filter(
      (name) =>
        !existsSync(join(LUCIDE, `${name.replace(/^lucide-/, '')}.svg`)),
    )
    expect(missing).toEqual([])
  })

  it('table keys are normalized (lower case, no punctuation)', () => {
    const bad = Object.keys(BUTTON_ICONS).filter(
      (key) => key !== key.toLowerCase().trim() || /[….:!{}]$/u.test(key),
    )
    expect(bad).toEqual([])
  })
})
