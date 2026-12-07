import { afterEach, describe, expect, it, vi } from 'vitest'

// the real list builder lives in the framework (aliased to stubs in the test env)
const framework = vi.hoisted(() => ({ getFilterableFields: vi.fn() }))
vi.mock('@framework/ui/components/Filter/getFilterableFields', () => framework)

import { translatedFilterFields } from '../../src/components/Settings/WorkflowAutomations/workflowFilterFields'

const realUnderscore = globalThis.__
afterEach(() => {
  globalThis.__ = realUnderscore
  framework.getFilterableFields.mockReset()
})

describe('translatedFilterFields', () => {
  it('translates each label and keeps the field list and identifiers as built', () => {
    globalThis.__ = (text) => `HU(${text})`
    framework.getFilterableFields.mockReturnValue([
      {
        label: 'Created By',
        value: 'owner',
        fieldname: 'owner',
        fieldtype: 'Link',
        options: 'User',
      },
      {
        label: 'Primary email',
        value: 'email',
        fieldname: 'email',
        fieldtype: 'Data',
      },
    ])
    const fields = translatedFilterFields([{ fieldname: 'email' }], 'CRM Lead')
    expect(framework.getFilterableFields).toHaveBeenCalledWith(
      [{ fieldname: 'email' }],
      'CRM Lead',
    )
    expect(fields.map((f) => f.label)).toEqual([
      'HU(Created By)',
      'HU(Primary email)',
    ])
    expect(fields.map((f) => f.fieldname)).toEqual(['owner', 'email'])
    expect(fields[0]).toMatchObject({
      value: 'owner',
      fieldtype: 'Link',
      options: 'User',
    })
  })

  it('keeps an untranslated label as it is', () => {
    globalThis.__ = (text) => text
    framework.getFilterableFields.mockReturnValue([
      { label: 'Primary email', fieldname: 'email' },
    ])
    expect(translatedFilterFields([], 'CRM Lead')[0].label).toBe(
      'Primary email',
    )
  })

  it('gives an empty list, not an error, when the framework cannot build one', () => {
    framework.getFilterableFields.mockImplementation(() => {
      throw new Error('Meta changed')
    })
    expect(translatedFilterFields(null, 'CRM Lead')).toEqual([])
  })

  it('passes missing Meta fields as an empty list', () => {
    framework.getFilterableFields.mockReturnValue([])
    translatedFilterFields(undefined, 'CRM Lead')
    expect(framework.getFilterableFields).toHaveBeenCalledWith([], 'CRM Lead')
  })
})
