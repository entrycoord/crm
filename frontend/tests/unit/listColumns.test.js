import { describe, expect, it } from 'vitest'
import { fitColumnsToWidth, fitStatusColumn } from '@/utils/listColumns.js'

const columns = [
  { key: 'lead_name', width: '12rem' },
  { key: 'status', width: '8rem' },
]

describe('fitStatusColumn', () => {
  it('widens the status column to the longest status name', () => {
    const fitted = fitStatusColumn(columns, ['Beérkezett', 'Awaiting a reply'])
    expect(fitted[1].width).toBe('10.5rem')
    expect(fitted[0]).toBe(columns[0])
  })

  it('never narrows a column that is already wide enough', () => {
    const wide = [{ key: 'status', width: '16rem' }]
    expect(fitStatusColumn(wide, ['Beérkezett'])).toEqual(wide)
  })

  it('caps the width so one very long name cannot take the table', () => {
    const fitted = fitStatusColumn(columns, ['x'.repeat(80)])
    expect(fitted[1].width).toBe('14rem')
  })

  it('leaves the columns alone without status names or without a rem width', () => {
    expect(fitStatusColumn(columns, [])).toBe(columns)
    const px = [{ key: 'status', width: '90px' }]
    expect(fitStatusColumn(px, ['Awaiting a reply'])).toEqual(px)
  })
})

describe('fitColumnsToWidth', () => {
  const lead = [
    { key: 'lead_name', width: '12rem' },
    { key: 'organization', width: '10rem' },
    { key: 'status', width: '10.5rem' },
    { key: 'email', width: '12rem' },
    { key: 'mobile_no', width: '11rem' },
    { key: '_assign', width: '10rem' },
    { key: 'modified', width: '8rem' },
  ]
  // selectable list in a 1200 px pane at desktop: 14 + 7 gaps of 16 + row padding 16 + margin 40
  const rowPx = (cols) =>
    cols.reduce((sum, c) => sum + parseFloat(c.width) * 16, 0) +
    14 +
    16 * cols.length +
    16 +
    40

  it('cuts the widest columns evenly until the row fits the pane', () => {
    const fitted = fitColumnsToWidth(lead, 1200, { selectable: true })
    expect(rowPx(fitted)).toBeLessThanOrEqual(1200)
    expect(rowPx(fitted)).toBeGreaterThan(1200 - 40)
    const widths = Object.fromEntries(fitted.map((c) => [c.key, c.width]))
    expect(widths.status).toBe('10.5rem')
    expect(widths.modified).toBe('8rem')
    expect(widths.mobile_no).toBe('11rem')
    expect(widths._assign).toBe('7rem')
    expect(widths.lead_name).toBe(widths.email)
    expect(parseFloat(widths.lead_name)).toBeGreaterThanOrEqual(8.5)
  })

  it('stops cutting once the lean column alone made the row fit', () => {
    const slightly = lead.map((c) => ({ ...c }))
    const fitted = fitColumnsToWidth(slightly, 1320, { selectable: true })
    const widths = Object.fromEntries(fitted.map((c) => [c.key, c.width]))
    expect(widths.lead_name).toBe('12rem')
    expect(parseFloat(widths._assign)).toBeLessThan(10)
    expect(parseFloat(widths._assign)).toBeGreaterThanOrEqual(7)
  })

  it('leaves a table that already fits as it was saved', () => {
    expect(fitColumnsToWidth(lead, 1600, { selectable: true })).toBe(lead)
  })

  it('never goes below the floor, even when the pane is tiny', () => {
    const fitted = fitColumnsToWidth(lead, 300, { selectable: true })
    expect(Math.min(...fitted.map((c) => parseFloat(c.width)))).toBeGreaterThanOrEqual(6)
    expect(fitted.find((c) => c.key === 'status').width).toBe('10.5rem')
    expect(fitted.find((c) => c.key === 'mobile_no').width).toBe('11rem')
  })

  it('keeps fixed-pixel columns and non-rem widths alone', () => {
    const liked = [{ key: '_liked_by', width: '50px' }, ...lead]
    const fitted = fitColumnsToWidth(liked, 1200, { selectable: true })
    expect(fitted[0]).toBe(liked[0])
    const odd = [{ key: 'a', width: 'auto' }]
    expect(fitColumnsToWidth(odd, 100)).toBe(odd)
  })

  it('a shrunk column points at the saved one so a resize can be written back', () => {
    const fitted = fitColumnsToWidth(lead, 1200, { selectable: true })
    const shrunk = fitted.find((c) => c.key === 'lead_name')
    expect(shrunk.source).toBe(lead[0])
    expect(Object.keys(shrunk)).not.toContain('source')
    expect(fitColumnsToWidth(lead, 0)).toBe(lead)
  })
})
