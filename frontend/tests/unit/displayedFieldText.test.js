import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import { displayedFieldText } from '../../src/translation'

const hu = { Apps: 'Alkalmazások', 'Log out': 'Kijelentkezés' }
const translate = (text) => hu[text] || text

const read = (file) =>
  fs.readFileSync(path.resolve(import.meta.dirname, '../../src', file), 'utf8')

describe('displayedFieldText (N20: Home actions grid and row editor)', () => {
  const label = { fieldname: 'label', fieldtype: 'Data' }

  it('translates the English label a standard row carries, the stored value stays', () => {
    const row = { name1: 'app_selector', label: 'Apps', is_standard: 1 }
    expect(displayedFieldText(label, row, translate)).toBe('Alkalmazások')
    expect(row.label).toBe('Apps')
  })

  it('leaves the label of a row the user added as typed', () => {
    const row = { label: 'Log out', is_standard: 0 }
    expect(displayedFieldText(label, row, translate)).toBe('Log out')
  })

  it('shows a Select by the translated label of the chosen option', () => {
    const type = {
      fieldname: 'type',
      fieldtype: 'Select',
      options: [
        { label: 'Útvonal', value: 'Route' },
        { label: 'Elválasztó', value: 'Separator' },
      ],
    }
    expect(displayedFieldText(type, { type: 'Route' }, translate)).toBe('Útvonal')
    expect(displayedFieldText(type, { type: 'Other' }, translate)).toBe('Other')
  })

  it('does not touch other text fields, even of a standard row', () => {
    const route = { fieldname: 'route', fieldtype: 'Data' }
    expect(displayedFieldText(route, { route: '#', is_standard: 1 }, translate)).toBe('#')
  })

  it('the grid cell and the row editor field both show it', () => {
    expect(read('components/Controls/Grid.vue')).toContain('displayedFieldText(field, row, __)')
    expect(read('components/FieldLayout/Field.vue')).toContain('displayedFieldText(field, data, __)')
  })
})
