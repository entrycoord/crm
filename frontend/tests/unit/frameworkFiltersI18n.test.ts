import { afterEach, beforeAll, describe, expect, it } from 'vitest'
import {
  installFrameworkFiltersI18n,
  localizeFrameworkFilters,
} from '@/utils/frameworkFiltersI18n'
import fs from 'node:fs'
import path from 'node:path'

// The vitest alias points `@framework/ui` at stubs, so the real framework sources are loaded
// by relative path: this is the check that fails when a framework update moves the operator
// lists. Skipped where the frappe sources are not next to this app (the bench has them).
const FRAMEWORK = path.resolve(
  import.meta.dirname,
  '../../../../../development/frappe-bench/apps/frappe/ui/src/components',
)
const available = fs.existsSync(path.join(FRAMEWORK, 'Filter/operators.ts'))
let real: any

beforeAll(async () => {
  if (!available) return
  const operators =
    await import('../../../../../development/frappe-bench/apps/frappe/ui/src/components/Filter/operators.ts')
  const control =
    await import('../../../../../development/frappe-bench/apps/frappe/ui/src/components/Filter/valueControl.ts')
  const condition =
    await import('../../../../../development/frappe-bench/apps/frappe/ui/src/components/ConditionBuilder/internal/operators.ts')
  real = {
    getOperators: operators.getOperators,
    valueControl: control.valueControl,
    conditionOperators: condition.conditionOperators,
  }
})

const hu: Record<string, string> = {
  Equals: 'Egyenlő',
  'Not equals': 'Nem egyenlő',
  Is: 'Értéke',
  'Is not': 'Értéke nem',
  Set: 'Beállítva',
  'Not Set': 'Nincs megadva',
  'Last Week': 'Múlt hét',
}
const tr = (message: string) => hu[message] ?? message

const labels = (list: Array<{ label: string }>) => list.map((o) => o.label)
const fake = (fieldtypeLabels: Array<{ label: string; value: string }>) => ({
  getOperators: () => fieldtypeLabels,
  conditionOperators: () => fieldtypeLabels,
  valueControl: () => ({ props: { options: fieldtypeLabels } }),
})

afterEach(() => {
  delete (globalThis as any).__disableFrappeUiI18n
})

describe.skipIf(!available)('against the framework installed here', () => {
  it('translates every operator list, Set/Not Set and the time spans, and restores', () => {
    const before = {
      data: labels(real.getOperators('Data')),
      condition: labels(real.conditionOperators('Data')),
    }
    const handle = localizeFrameworkFilters(real, tr)

    // a framework change that moves these lists must break here, loudly
    expect(handle.skipped).toEqual([])
    expect(handle.msgids).toEqual(
      expect.arrayContaining([
        'Equals',
        'Not equals',
        'Is',
        'Is not',
        'Set',
        'Not Set',
        'Last Week',
      ]),
    )

    expect(labels(real.getOperators('Data'))).toContain('Egyenlő')
    expect(labels(real.conditionOperators('Data'))).toEqual(
      expect.arrayContaining(['Egyenlő', 'Értéke', 'Értéke nem']),
    )
    expect(labels(real.getOperators('Data'))).not.toContain('Equals')
    const set = real.valueControl({
      operator: 'is',
      field: { fieldname: 'x', fieldtype: 'Data' },
    } as any).props!.options!
    expect(labels(set)).toEqual(['Beállítva', 'Nincs megadva'])
    const spans = real.valueControl({
      operator: 'timespan',
      field: { fieldname: 'x', fieldtype: 'Date' },
    } as any).props!.options!
    expect(labels(spans)).toContain('Múlt hét')

    // stored values stay the framework's identifiers
    expect(real.getOperators('Data').map((o) => o.value)).toContain('equals')
    expect(set.map((o) => o.value)).toEqual(['set', 'not set'])
    expect(real.conditionOperators('Data').map((o) => o.value)).toContain(
      'is not',
    )

    handle.restore()
    expect(labels(real.getOperators('Data'))).toEqual(before.data)
    expect(labels(real.conditionOperators('Data'))).toEqual(before.condition)
  })

  it('reads the translation when the label is shown, not when it is installed', () => {
    let language: Record<string, string> = {}
    const handle = localizeFrameworkFilters(real, (m) => language[m] ?? m)
    expect(labels(real.getOperators('Data'))).toContain('Equals')
    language = { Equals: 'Egyenlő' }
    expect(labels(real.getOperators('Data'))).toContain('Egyenlő')
    handle.restore()
  })

  it('is safe to install twice', () => {
    const first = localizeFrameworkFilters(real, tr)
    const second = localizeFrameworkFilters(real, tr)
    expect(second.count).toBe(0)
    first.restore()
  })
})

describe.skipIf(!available)('when the framework changed', () => {
  it('skips what it cannot reach, keeps the English labels and does not throw', () => {
    const handle = localizeFrameworkFilters(
      {
        getOperators: () => {
          throw new Error('moved')
        },
        conditionOperators: () => [],
        valueControl: () => ({ props: {} }),
      },
      tr,
    )
    expect(handle.count).toBe(0)
    expect(handle.skipped.length).toBeGreaterThan(0)
  })

  it('leaves frozen options alone', () => {
    const frozen = Object.freeze({ label: 'Equals', value: 'equals' })
    const handle = localizeFrameworkFilters(
      { ...real, getOperators: () => [frozen], conditionOperators: () => [] },
      tr,
    )
    expect(frozen.label).toBe('Equals')
    handle.restore()
  })

  it('does nothing when switched off', () => {
    ;(globalThis as any).__disableFrappeUiI18n = true
    expect(installFrameworkFiltersI18n(real, tr)).toBeNull()
  })
})

describe('with stand-in framework functions', () => {
  it('translates what it is handed and keeps the stored values', () => {
    const options = [
      { label: 'Equals', value: 'equals' },
      { label: 'Is', value: 'is' },
    ]
    const handle = localizeFrameworkFilters(fake(options), tr)
    expect(labels(options)).toEqual(['Egyenlő', 'Értéke'])
    expect(options.map((o) => o.value)).toEqual(['equals', 'is'])
    expect(handle.msgids).toEqual(['Equals', 'Is'])
    handle.restore()
    expect(labels(options)).toEqual(['Equals', 'Is'])
  })

  it('reports a source that hands out nothing', () => {
    const handle = localizeFrameworkFilters(fake([]), tr)
    expect(handle.count).toBe(0)
    expect(handle.skipped.length).toBeGreaterThan(0)
  })
})
