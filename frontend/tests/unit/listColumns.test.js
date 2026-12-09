import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import {
  fitColumnsToWidth,
  fitStatusColumn,
  hasCellValue,
  phoneCardRoles,
} from '@/utils/listColumns.js'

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

describe('hasCellValue', () => {
  it('knows the cell shapes of the record lists', () => {
    expect(hasCellValue('Debrecen')).toBe(true)
    expect(hasCellValue({ label: 'Beérkezett', color: 'gray' })).toBe(true)
    expect(hasCellValue({ label: '3 napja', timeAgo: '3 napja' })).toBe(true)
    expect(hasCellValue([{ name: 'a@b.c' }])).toBe(true)
    expect(hasCellValue({ label: 'X', full_name: 'Y' })).toBe(true)
  })

  it('treats empty strings, empty lists, empty cells and formatted zero as no value', () => {
    for (const empty of [undefined, null, '', '  ', '[]', [], { label: '', timeAgo: '' }, 'Ft 0,00', '0', '0 %'])
      expect(hasCellValue(empty), String(empty)).toBe(false)
    expect(hasCellValue('Ft 5 940 000,00')).toBe(true)
    expect(hasCellValue('+36 30 555 014')).toBe(true)
  })
})

describe('phoneCardRoles', () => {
  const lead = [
    { key: 'lead_name' },
    { key: 'organization' },
    { key: 'status' },
    { key: 'email' },
    { key: 'mobile_no' },
    { key: '_assign' },
    { key: 'modified' },
  ]
  const row = {
    lead_name: { label: 'Sötét Teszt' },
    organization: '',
    status: { label: 'Beérkezett' },
    email: 'a@b.hu',
    mobile_no: '+36 30 555 014',
    _assign: [{ name: 'mark@mgb.test' }],
    modified: { label: 'x', timeAgo: '3 napja' },
  }

  it('first column is the title, status is the status, next three with a value are secondary', () => {
    expect(phoneCardRoles(lead, row)).toEqual({
      lead_name: 'title',
      organization: 'hidden',
      status: 'status',
      email: 'secondary',
      mobile_no: 'secondary',
      _assign: 'secondary',
      modified: 'hidden',
    })
  })

  it('follows the user column order: a moved phone column comes first', () => {
    const moved = [lead[0], lead[4], lead[3], lead[2], lead[5], lead[6]]
    const roles = phoneCardRoles(moved, row)
    expect(Object.keys(roles).filter((key) => roles[key] === 'secondary')).toEqual([
      'mobile_no',
      'email',
      '_assign',
    ])
  })

  it('an empty value never takes a secondary slot, so the next column moves up', () => {
    const roles = phoneCardRoles(lead, { ...row, mobile_no: '', email: '' })
    expect(roles.mobile_no).toBe('hidden')
    expect(roles._assign).toBe('secondary')
    expect(roles.modified).toBe('secondary')
  })

  it('skips the like heart, the comment counter and tick boxes', () => {
    const cols = [
      { key: '_liked_by' },
      { key: 'done', type: 'Check' },
      { key: 'title' },
      { key: '_comment_count' },
      { key: 'phone' },
    ]
    const roles = phoneCardRoles(cols, { _liked_by: '[]', done: true, title: 'T', _comment_count: 4, phone: '1' })
    expect(roles).toEqual({ _liked_by: 'hidden', done: 'hidden', title: 'title', _comment_count: 'hidden', phone: 'secondary' })
  })

  it('a list without a status column has no status role; a status or timestamp is never the title', () => {
    const cols = [{ key: 'status' }, { key: 'modified' }, { key: 'subject' }]
    const roles = phoneCardRoles(cols, { status: { label: 'Open' }, modified: { timeAgo: '1h' }, subject: 'Hi' })
    expect(roles.subject).toBe('title')
    expect(roles.status).toBe('status')
    expect(roles.modified).toBe('secondary')
    expect(Object.values(phoneCardRoles([{ key: 'a' }], { a: 'x' }))).toEqual(['title'])
  })

  it('caps the secondary values', () => {
    const cols = ['a', 'b', 'c', 'd', 'e'].map((key) => ({ key }))
    const roles = phoneCardRoles(cols, { a: '1', b: '2', c: '3', d: '4', e: '5' }, { max: 2 })
    expect(Object.values(roles)).toEqual(['title', 'secondary', 'secondary', 'hidden', 'hidden'])
  })
})

describe('phone card list views', () => {
  const view = (name) =>
    fs.readFileSync(
      path.resolve(import.meta.dirname, `../../src/components/ListViews/${name}ListView.vue`),
      'utf8',
    )

  it.each(['Leads', 'Deals', 'Contacts', 'Organizations', 'Tasks', 'CallLogs'])(
    '%sListView lays rows out as cards below md: class, hidden header, marked cells',
    (name) => {
      const source = view(name)
      expect(source).toContain('class="crm-phone-cards"')
      expect(source).toMatch(/<ListHeader\s+class="[^"]*max-md:hidden"/)
      expect(source).toContain('v-bind="phoneCell(column, row)"')
      expect(source).toContain('usePhoneListCells(() => props.columns)')
    },
  )

  it('the phone card layout only applies below md', () => {
    const css = fs.readFileSync(path.resolve(import.meta.dirname, '../../src/index.css'), 'utf8')
    const block = css.slice(css.indexOf('.crm-phone-cards') - 400)
    expect(block).toMatch(/@media \(max-width: 767\.98px\) \{\s*\.crm-phone-cards/)
  })
})
