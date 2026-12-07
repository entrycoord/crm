import { describe, expect, it, vi } from 'vitest'
import {
  layoutDialogActions,
  normalizeDialogAction,
  resolveActionsLayout,
} from '@/utils/formDialogActions'

const make = (actions) => actions.map((a, i) => normalizeDialogAction(a, i))
const labels = (group) => group.map((a) => a.label)

describe('normalizeDialogAction disabled', () => {
  it('a function is evaluated on the data it is given', () => {
    const action = { label: 'Save', disabled: (data) => !data.note }
    expect(normalizeDialogAction(action, 0, { note: '' }).disabled).toBe(true)
    expect(normalizeDialogAction(action, 0, { note: 'x' }).disabled).toBe(false)
    expect(normalizeDialogAction(action, 0).disabled).toBe(true)
  })

  it('a function that throws leaves the action enabled', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})
    const action = {
      label: 'Save',
      disabled: () => {
        throw new Error('x')
      },
    }
    expect(normalizeDialogAction(action, 0, {}).disabled).toBe(false)
    warn.mockRestore()
  })
})

describe('normalizeDialogAction', () => {
  it('keeps old actions working: label, variant, theme, icon', () => {
    const a = normalizeDialogAction(
      {
        label: 'Approve',
        variant: 'solid',
        theme: 'green',
        icon: 'lucide-check',
      },
      3,
    )
    expect(a).toMatchObject({
      index: 3,
      label: 'Approve',
      variant: 'solid',
      theme: 'green',
      icon: 'lucide-check',
      align: 'right',
      iconOnly: false,
      disabled: false,
    })
  })

  it('always has an icon: table icon of the label, else the fallback', () => {
    expect(normalizeDialogAction({ label: 'Save' }, 0).icon).toBe('lucide-save')
    expect(normalizeDialogAction({ label: 'Cancel' }, 0).icon).toBe('lucide-x')
    expect(normalizeDialogAction({ label: 'Do the thing' }, 0).icon).toBe(
      'lucide-mouse-pointer-click',
    )
  })

  it('icon-only uses the label as tooltip unless a tooltip is given', () => {
    expect(
      normalizeDialogAction({ label: 'Save', iconOnly: true }, 0),
    ).toMatchObject({ iconOnly: true, tooltip: 'Save' })
    expect(
      normalizeDialogAction(
        { label: 'Save', iconOnly: true, tooltip: 'Store' },
        0,
      ).tooltip,
    ).toBe('Store')
    expect(normalizeDialogAction({ label: 'Save' }, 0).tooltip).toBeUndefined()
  })

  it('passes iconRight and disabled, ignores an unknown align', () => {
    const a = normalizeDialogAction(
      {
        label: 'Next',
        iconRight: 'lucide-arrow-right',
        disabled: 1,
        align: 'middle',
      },
      0,
    )
    expect(a).toMatchObject({
      iconRight: 'lucide-arrow-right',
      disabled: true,
      align: 'right',
    })
  })

  it('survives garbage (null, string, missing label)', () => {
    for (const bad of [null, undefined, 'x', 7, {}]) {
      const a = normalizeDialogAction(bad, 0)
      expect(a.label).toBe('')
      expect(a.icon).toBe('lucide-mouse-pointer-click')
    }
  })
})

describe('layoutDialogActions', () => {
  it('row: left group at the left, right group at the right, order kept', () => {
    const rows = layoutDialogActions(
      make([
        { label: 'Bypass', align: 'left' },
        { label: 'Save' },
        { label: 'Next', variant: 'solid' },
      ]),
    )
    expect(rows.layout).toBe('row')
    expect(labels(rows.left)).toEqual(['Bypass'])
    expect(labels(rows.right)).toEqual(['Save', 'Next'])
  })

  it('row: the solid (main) action ends its group even when listed first', () => {
    const rows = layoutDialogActions(
      make([
        { label: 'Move on', variant: 'solid' },
        { label: 'Save' },
        { label: 'Other' },
      ]),
    )
    expect(labels(rows.right)).toEqual(['Save', 'Other', 'Move on'])
  })

  it('row: with no left action the left group is empty', () => {
    const rows = layoutDialogActions(make([{ label: 'Go', variant: 'solid' }]))
    expect(rows.left).toEqual([])
  })

  it('column: the old stack, in the order the script gave', () => {
    const rows = layoutDialogActions(
      make([
        { label: 'A', variant: 'solid' },
        { label: 'B', align: 'left' },
        { label: 'C' },
      ]),
      'column',
    )
    expect(rows.layout).toBe('column')
    expect(rows.left).toEqual([])
    expect(labels(rows.right)).toEqual(['A', 'B', 'C'])
  })

  it('empty list and nullish entries are fine', () => {
    expect(layoutDialogActions([])).toEqual({
      layout: 'row',
      left: [],
      right: [],
    })
    expect(layoutDialogActions([null]).right).toEqual([])
  })

  it('resolveActionsLayout: unknown means row', () => {
    expect(resolveActionsLayout('column')).toBe('column')
    expect(resolveActionsLayout('row')).toBe('row')
    expect(resolveActionsLayout('grid')).toBe('row')
    expect(resolveActionsLayout(undefined)).toBe('row')
  })
})
