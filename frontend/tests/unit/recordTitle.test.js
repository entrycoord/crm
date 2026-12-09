import { afterEach, describe, expect, it } from 'vitest'
import { recordTitle } from '@/utils/recordTitle.js'

const dealChain = [
  ['organization'],
  ['organization_name'],
  ['lead_name'],
  ['first_name', 'last_name'],
]

afterEach(() => {
  delete window.record_title_fields
})

describe('recordTitle', () => {
  it('uses the first entry of the server chain that has a value', () => {
    window.record_title_fields = { 'CRM Deal': dealChain }
    expect(
      recordTitle({ organization: 'Acme', lead_name: 'Ann Lee' }, 'CRM Deal'),
    ).toBe('Acme')
    expect(
      recordTitle({ organization: '', lead_name: 'Ann Lee' }, 'CRM Deal'),
    ).toBe('Ann Lee')
  })

  it('joins the fields of a group and skips a blank one', () => {
    window.record_title_fields = { 'CRM Deal': dealChain }
    expect(
      recordTitle({ first_name: 'Ann', last_name: 'Lee' }, 'CRM Deal'),
    ).toBe('Ann Lee')
    expect(
      recordTitle({ first_name: 'Ann', last_name: null }, 'CRM Deal'),
    ).toBe('Ann')
    expect(recordTitle({ organization: '   ' }, 'CRM Deal', '', 'D-1')).toBe(
      'D-1',
    )
  })

  it('falls back to the record id, then to the name of the doc', () => {
    window.record_title_fields = { 'CRM Deal': dealChain }
    expect(recordTitle({ name: 'D-2' }, 'CRM Deal')).toBe('D-2')
    expect(recordTitle(undefined, 'CRM Deal', '', 'D-3')).toBe('D-3')
  })

  it('reads only the title field when the boot carries no chain', () => {
    expect(
      recordTitle({ organization: 'Acme' }, 'CRM Deal', 'organization'),
    ).toBe('Acme')
    expect(recordTitle({ name: 'D-4', lead_name: 'x' }, 'CRM Deal')).toBe('D-4')
  })
})
