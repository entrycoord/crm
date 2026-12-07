import { beforeEach, describe, expect, it, vi } from 'vitest'

let messages = {}
vi.mock('frappe-ui', () => ({ getConfig: () => messages }))

import { contextTranslation } from '@/translation'
import {
  statusFilterLabel,
  statusFilterOptions,
} from '@/components/ConditionsFilter/statusFilter'

const plain = { New: 'Új', Open: 'Nyitott' }
const translate = (value) => plain[value] || value

beforeEach(() => {
  messages = {}
})

describe('contextTranslation', () => {
  it('finds only the text registered for exactly that context', () => {
    messages = { 'Quoted:CRM Lead Status': 'Sent', Quoted: 'Plain' }
    expect(contextTranslation('Quoted', 'CRM Lead Status')).toBe('Sent')
    expect(contextTranslation('Quoted', 'CRM Deal Status')).toBeNull()
    expect(contextTranslation('Quoted', null)).toBeNull()
    expect(contextTranslation('', 'CRM Lead Status')).toBeNull()
  })

  it('never throws, whatever the config holds', () => {
    messages = null
    expect(contextTranslation('x', 'y')).toBeNull()
  })
})

describe('status labels with translation context', () => {
  it('a Translation record with the status DocType as context translates any status name', () => {
    messages = { 'Quoted:CRM Lead Status': 'Sent' }
    expect(statusFilterLabel('CRM Lead Status', 'Quoted', translate)).toBe(
      'Sent',
    )
    // the same name in another status doctype is not translated
    expect(statusFilterLabel('CRM Deal Status', 'Quoted', translate)).toBe(
      'Quoted',
    )
  })

  it('the context text wins over the shipped vocabulary', () => {
    messages = { 'New:CRM Lead Status': 'Beérkezett' }
    expect(statusFilterLabel('CRM Lead Status', 'New', translate)).toBe(
      'Beérkezett',
    )
  })

  it('a custom name is NOT translated through the context-less catalog', () => {
    messages = { Open: 'Nyitott' }
    expect(statusFilterLabel('CRM Lead Status', 'Open', translate)).toBe('Open')
  })

  it('the seeded vocabulary still translates without context', () => {
    expect(statusFilterLabel('CRM Lead Status', 'New', translate)).toBe('Új')
  })

  it('other doctypes and odd values are returned as they are', () => {
    messages = { 'Quoted:CRM Lead Source': 'x' }
    expect(statusFilterLabel('CRM Lead Source', 'Quoted', translate)).toBe(
      'Quoted',
    )
    expect(statusFilterLabel('CRM Lead Status', '', translate)).toBe('')
    expect(statusFilterLabel('CRM Lead Status', null, translate)).toBeNull()
  })

  it('options carry the label, the value stays the stored name', () => {
    messages = { 'Quoted:CRM Lead Status': 'Sent' }
    expect(
      statusFilterOptions(
        'CRM Lead Status',
        [{ value: 'Quoted' }, { value: 'New' }],
        translate,
      ),
    ).toEqual([
      { label: 'Sent', value: 'Quoted' },
      { label: 'Új', value: 'New' },
    ])
  })
})
