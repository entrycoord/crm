import { describe, expect, it } from 'vitest'
import {
  checklistRows,
  noteHasText,
  patchChecklistItem,
} from '@/utils/checklist'

describe('noteHasText', () => {
  it('is false for empty values and an empty editor paragraph', () => {
    for (const html of [
      '',
      '<p></p>',
      '<p> </p>',
      '<p>&nbsp;</p>',
      null,
      undefined,
      3,
    ]) {
      expect(noteHasText(html)).toBe(false)
    }
  })
  it('is true for visible text, also inside formatting', () => {
    expect(noteHasText('<p>ok</p>')).toBe(true)
    expect(noteHasText('<p><strong>x</strong></p>')).toBe(true)
  })
})

describe('checklistRows', () => {
  it('builds a row per item with defaults', () => {
    const rows = checklistRows([
      { key: 'a', label: 'First', checked: 1 },
      {
        name: 'b',
        label: ' Second ',
        disabled: true,
        icon: 'lucide-zap',
        iconTooltip: 'Automatic',
      },
      { label: 'Third', note: '<p>n</p>', noteEnabled: false },
    ])
    expect(rows.map((r) => r.key)).toEqual(['a', 'b', '2'])
    expect(rows[0]).toMatchObject({
      checked: true,
      disabled: false,
      noteEnabled: true,
      hasNote: false,
    })
    expect(rows[1]).toMatchObject({
      label: 'Second',
      disabled: true,
      icon: 'lucide-zap',
      iconTooltip: 'Automatic',
    })
    expect(rows[2]).toMatchObject({ noteEnabled: false, hasNote: true })
  })

  it('survives a broken list: not an array, junk entries, no label', () => {
    expect(checklistRows(undefined)).toEqual([])
    expect(checklistRows('x')).toEqual([])
    expect(
      checklistRows([null, 5, 'a', {}, { label: '' }, { label: 7 }]),
    ).toEqual([])
  })

  it('keeps the original position as index even when rows are skipped', () => {
    const rows = checklistRows([null, { label: 'Only' }])
    expect(rows[0].index).toBe(1)
  })
})

describe('patchChecklistItem', () => {
  const items = [
    { key: 'a', label: 'A', snapshot: { x: 1 } },
    { key: 'b', label: 'B' },
  ]
  it('returns a new array with the patch merged, other keys kept', () => {
    const next = patchChecklistItem(items, 0, { checked: true })
    expect(next).not.toBe(items)
    expect(next[0]).toEqual({
      key: 'a',
      label: 'A',
      snapshot: { x: 1 },
      checked: true,
    })
    expect(next[1]).toBe(items[1])
    expect(items[0].checked).toBeUndefined()
  })
  it('ignores an unknown index and a non-array', () => {
    expect(patchChecklistItem(items, 9, { checked: true })).toEqual(items)
    expect(patchChecklistItem(undefined, 0, {})).toEqual([])
  })
})
