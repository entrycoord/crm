import { describe, expect, it } from 'vitest'
import {
  dealWithAcceptedQuotation,
  defaultAcceptedQuotation,
  quotationCandidates,
  quotationOptions,
} from '@/utils/acceptedQuotation'

const q = (name, values = {}) => ({
  name,
  docstatus: 1,
  status: 'Open',
  crm_deal: null,
  grand_total: 100,
  currency: 'USD',
  ...values,
})

describe('quotationCandidates', () => {
  it('drops cancelled quotations and those already on a deal', () => {
    const rows = [
      q('A'),
      q('B', { docstatus: 2, status: 'Cancelled' }),
      q('C', { crm_deal: 'DEAL-1' }),
      q('D', { docstatus: 0, status: 'Draft' }),
    ]
    expect(quotationCandidates(rows).map((r) => r.name)).toEqual(['A', 'D'])
  })

  it('copes with no rows', () => {
    expect(quotationCandidates(null)).toEqual([])
    expect(quotationCandidates(undefined)).toEqual([])
  })
})

describe('defaultAcceptedQuotation', () => {
  it('picks the only live submitted quotation', () => {
    const candidates = [
      q('A'),
      q('B', { docstatus: 0, status: 'Draft' }),
      q('C', { status: 'Lost' }),
    ]
    expect(defaultAcceptedQuotation(candidates)).toBe('A')
  })

  it('picks nothing when it is ambiguous or there is none', () => {
    expect(defaultAcceptedQuotation([q('A'), q('B')])).toBe('')
    expect(defaultAcceptedQuotation([])).toBe('')
    expect(defaultAcceptedQuotation(null)).toBe('')
    expect(
      defaultAcceptedQuotation([q('D', { docstatus: 0, status: 'Draft' })]),
    ).toBe('')
  })

  it('counts an ordered quotation as live', () => {
    expect(defaultAcceptedQuotation([q('A', { status: 'Ordered' })])).toBe('A')
  })
})

describe('quotationOptions', () => {
  const translate = (text) => `T:${text}`
  const money = (value, currency) => `${currency} ${value}`

  it('starts with the translated none choice and describes each quotation', () => {
    const options = quotationOptions(
      [q('A', { crm_variant: 'Premium' }), q('B')],
      translate,
      money,
    )
    expect(options).toEqual([
      { label: 'T:None', value: '' },
      { label: 'A · Premium · USD 100', value: 'A' },
      { label: 'B · USD 100', value: 'B' },
    ])
  })

  it('has only the none choice without quotations', () => {
    expect(quotationOptions([], translate, money)).toEqual([
      { label: 'T:None', value: '' },
    ])
  })
})

describe('dealWithAcceptedQuotation', () => {
  it('names the accepted quotation only when one is chosen', () => {
    const deal = { status: 'Open' }
    expect(dealWithAcceptedQuotation(deal, 'A')).toEqual({
      status: 'Open',
      accepted_quotation: 'A',
    })
    expect(dealWithAcceptedQuotation(deal, '')).toBe(deal)
    expect(deal).toEqual({ status: 'Open' })
  })
})
