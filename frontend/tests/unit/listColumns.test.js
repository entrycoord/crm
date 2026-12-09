import { describe, expect, it } from 'vitest'
import { fitStatusColumn } from '@/utils/listColumns.js'

const columns = [
  { key: 'lead_name', width: '12rem' },
  { key: 'status', width: '8rem' },
]

describe('fitStatusColumn', () => {
  it('widens the status column to the longest status name', () => {
    const fitted = fitStatusColumn(columns, ['Beérkezett', 'Megrendelés lett'])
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
    expect(fitStatusColumn(px, ['Megrendelés lett'])).toEqual(px)
  })
})
