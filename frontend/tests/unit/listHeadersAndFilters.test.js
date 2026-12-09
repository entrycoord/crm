import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'

const read = (file) =>
  fs.readFileSync(path.resolve(import.meta.dirname, '../../src', file), 'utf8')

describe('quick filters', () => {
  const controls = read('components/ViewControls.vue')

  it('wrap on desktop instead of scrolling behind the buttons', () => {
    expect(controls).toMatch(/quick-filters flex min-h-9 flex-1 flex-wrap/)
  })

  it('get their own full-width row on a phone, with the next field peeking in', () => {
    expect(controls).toMatch(/quick-filters flex w-full snap-x[^"]*overflow-x-auto/)
    expect(controls).toContain('class="m-1 w-36 shrink-0 snap-start"')
  })

  it('end a placeholder that is too long for its field with an ellipsis', () => {
    expect(controls).toMatch(
      /\.quick-filters input::placeholder[^}]*text-overflow: ellipsis/,
    )
  })
})

describe('list columns', () => {
  it('a renamed column is marked, so only an untouched one follows its field label', () => {
    const settings = read('components/ColumnSettings.vue')

    expect(settings).toContain('custom_label = 1')
    expect(settings).toMatch(/c\.old && c\.label !== c\.old\.label/)
  })

  it.each(['Leads', 'Deals'])(
    '%sListView fits the row to the scroll area and writes a resize back to the saved column',
    (name) => {
      const view = read(`components/ListViews/${name}ListView.vue`)

      expect(view).toContain('fitColumnsToWidth(props.columns, paneWidth.value')
      expect(view).toContain(':columns="fittedColumns"')
      expect(view).toContain('column.source.width = width')
    },
  )
})
