import { describe, expect, it } from 'vitest'
import {
  canDeleteStatus,
  mergeReferences,
  movedList,
  orderedNames,
  referenceHint,
  sameOrder,
  serverMessage,
  startingStatusProblem,
  typeChange,
} from '@/utils/statusSettings'

describe('serverMessage', () => {
  it('takes the first message without the HTML Frappe adds', () => {
    expect(
      serverMessage({
        messages: ['A status named <strong>A &amp; B</strong> already exists.'],
      }),
    ).toBe('A status named A & B already exists.')
  })

  it('falls back to the error text, then to the given fallback, never to nothing', () => {
    expect(serverMessage({ message: 'boom' }, 'x')).toBe('boom')
    expect(serverMessage({}, 'fallback')).toBe('fallback')
    expect(serverMessage(null, 'fallback')).toBe('fallback')
    expect(serverMessage({ messages: [] })).toBe('')
  })
})

describe('order helpers', () => {
  const statuses = [{ name: 'A' }, { name: 'B' }, { name: 'C' }]

  it('lists the names and compares orders', () => {
    expect(orderedNames(statuses)).toEqual(['A', 'B', 'C'])
    expect(orderedNames(null)).toEqual([])
    expect(sameOrder(['A', 'B'], ['A', 'B'])).toBe(true)
    expect(sameOrder(['A', 'B'], ['B', 'A'])).toBe(false)
    expect(sameOrder(['A'], ['A', 'B'])).toBe(false)
  })

  it('moves an item without touching the input', () => {
    const list = ['A', 'B', 'C', 'D']
    expect(movedList(list, 0, 2)).toEqual(['B', 'C', 'A', 'D'])
    expect(movedList(list, 3, 0)).toEqual(['D', 'A', 'B', 'C'])
    expect(list).toEqual(['A', 'B', 'C', 'D'])
    expect(movedList(list, 1, 1)).toEqual(list)
    expect(movedList(list, 9, 0)).toEqual(list)
    expect(movedList(list, -1, 0)).toEqual(list)
  })

  it('flags a closed state as the starting status', () => {
    expect(startingStatusProblem([{ type: 'Lost' }, { type: 'Open' }])).toBe(
      true,
    )
    expect(startingStatusProblem([{ type: 'Won' }])).toBe(true)
    expect(startingStatusProblem([{ type: 'Open' }, { type: 'Lost' }])).toBe(
      false,
    )
    expect(startingStatusProblem([])).toBe(false)
    expect(startingStatusProblem(null)).toBe(false)
  })

  it('allows deleting only an unused status that is not the last one', () => {
    const two = [
      { name: 'A', used: 0 },
      { name: 'B', used: 3 },
    ]
    expect(canDeleteStatus(two[0], two)).toBe(true)
    expect(canDeleteStatus(two[1], two)).toBe(false)
    expect(canDeleteStatus(two[0], [two[0]])).toBe(false)
    // unknown usage (a read-only user) never enables the button
    expect(canDeleteStatus({ name: 'A', used: null }, two)).toBe(false)
    expect(canDeleteStatus(null, two)).toBe(false)
  })
})

describe('mergeReferences', () => {
  const preview = {
    total: 7,
    records: [
      { doctype: 'CRM Lead', label: 'Lead', count: 5, names: ['L1', 'L2'] },
      { doctype: 'CRM Deal', label: 'Deal', count: 0, names: [] },
    ],
    extensions: [
      {
        label: 'Automation flows',
        doctype: 'Automation Flow',
        count: 2,
        names: ['AUTO-1'],
      },
    ],
    text_places: [
      {
        doctype: 'Server Script',
        label: 'Server Script',
        count: 1,
        names: ['S'],
        more: true,
      },
    ],
    views: [{ name: 4, label: 'Board', type: 'kanban' }],
    translations: { with_context: 1, without_context: 2 },
  }

  it('lists what a merge touches and ignores empty rows', () => {
    const refs = mergeReferences(preview)
    expect(refs.total).toBe(7)
    expect(refs.records.map((row) => [row.label, row.count])).toEqual([
      ['Lead', 5],
    ])
    expect(refs.extensions[0]).toMatchObject({
      label: 'Automation flows',
      count: 2,
    })
    expect(refs.textPlaces[0]).toMatchObject({ more: true })
    expect(refs.views).toEqual([{ key: '4', label: 'Board', type: 'kanban' }])
    expect(refs.translations).toBe(3)
    expect(refs.hasUnchangedPlaces).toBe(true)
  })

  it('survives missing or odd sections (the dialog shows less, never breaks)', () => {
    for (const odd of [
      null,
      undefined,
      {},
      { records: 'x', views: {}, translations: 5, extensions: [null, 1] },
    ]) {
      const refs = mergeReferences(odd)
      expect(refs.records).toEqual([])
      expect(refs.views).toEqual([])
      expect(refs.total).toBe(0)
      expect(refs.hasUnchangedPlaces).toBe(false)
    }
  })

  it('tells when the type of the records changes', () => {
    expect(typeChange({ type: 'Won', target: { type: 'Open' } })).toEqual({
      from: 'Won',
      to: 'Open',
    })
    expect(typeChange({ type: 'Open', target: { type: 'Open' } })).toBeNull()
    expect(typeChange({ type: 'Open', target: null })).toBeNull()
    expect(typeChange(null)).toBeNull()
  })
})

describe('referenceHint', () => {
  it('shows three names and counts the rest', () => {
    expect(referenceHint(['A', 'B', 'C', 'D'], 10)).toBe('A, B, C +7')
    expect(referenceHint(['A', 'B'], 2)).toBe('A, B')
    expect(referenceHint(['A', 'B', 'C'], 3)).toBe('A, B, C')
  })

  it('is empty without names and survives odd input', () => {
    expect(referenceHint([], 5)).toBe('')
    expect(referenceHint(null, 5)).toBe('')
    expect(referenceHint(['A'], undefined)).toBe('A')
  })
})
