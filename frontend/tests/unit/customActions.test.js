import { describe, expect, it } from 'vitest'
import {
  MAX_VISIBLE_HEADER_ACTIONS,
  WIDE_HEADER_MIN_WIDTH,
  actionBadge,
  planGroupButton,
  planHeaderActions,
} from '@/utils/customActions'

const act = (label, extra = {}) => ({ label, onClick: () => {}, ...extra })
const labels = (list) => list.map((e) => e.label)

describe('planHeaderActions', () => {
  const actions = [
    act('Quotation', { icon: 'lucide-file-text' }),
    act('Stop follow-up', { secondary: true }),
    act('Save'),
  ]

  it('wide: icon + label buttons, a secondary action waits behind the others', () => {
    const { buttons, menu } = planHeaderActions(actions, { wide: true })
    expect(labels(buttons)).toEqual(['Quotation', 'Save', 'Stop follow-up'])
    expect(buttons.every((b) => b.iconOnly === false)).toBe(true)
    expect(menu).toEqual([])
  })

  it('narrow: icon-only buttons with tooltip', () => {
    const { buttons } = planHeaderActions(actions, { wide: false })
    expect(buttons.every((b) => b.iconOnly && b.tooltip === b.label)).toBe(true)
  })

  it('at most MAX_VISIBLE_HEADER_ACTIONS buttons, at any width; the rest is the menu, secondary ones last', () => {
    const many = [
      act('A'),
      act('Stop follow-up', { secondary: true }),
      act('B'),
      act('C'),
      act('D'),
    ]
    for (const wide of [true, false]) {
      const { buttons, menu } = planHeaderActions(many, { wide })
      expect(buttons).toHaveLength(MAX_VISIBLE_HEADER_ACTIONS)
      expect(labels(buttons)).toEqual(['A', 'B', 'C'])
      expect(labels(menu)).toEqual(['D', 'Stop follow-up'])
      expect(menu.every((entry) => entry.icon)).toBe(true)
    }
  })

  it('priority orders the actions: lower first, equal keeps the script order; secondary counts as 100', () => {
    const { buttons, menu } = planHeaderActions(
      [
        act('Late', { priority: 50 }),
        act('Plain 1'),
        act('Second', { secondary: true }),
        act('Plain 2'),
        act('First', { priority: -1 }),
        act('Explicit secondary', { secondary: true, priority: 10 }),
      ],
      { wide: true },
    )
    expect(labels(buttons)).toEqual(['First', 'Plain 1', 'Plain 2'])
    expect(labels(menu)).toEqual(['Explicit secondary', 'Late', 'Second'])
  })

  it('mobile: everything goes to the menu', () => {
    const { buttons, menu } = planHeaderActions(actions, {
      wide: true,
      mobile: true,
    })
    expect(buttons).toEqual([])
    expect(labels(menu)).toHaveLength(3)
  })

  it('every entry has an icon: script, table, fallback', () => {
    const { buttons } = planHeaderActions(
      [act('X', { icon: 'lucide-star' }), act('Save'), act('Unheard of')],
      { wide: true },
    )
    expect(buttons.map((b) => b.icon)).toEqual([
      'lucide-star',
      'lucide-save',
      'lucide-mouse-pointer-click',
    ])
  })

  it('an explicit tooltip wins over the label', () => {
    const { buttons } = planHeaderActions(
      [act('A', { tooltip: 'Longer help' })],
      {
        wide: false,
      },
    )
    expect(buttons[0].tooltip).toBe('A: Longer help')
  })

  it('wide: an explicit tooltip stays as it is, no badge text is shown by the component', () => {
    const { buttons } = planHeaderActions(
      [act('A', { tooltip: 'Longer help' })],
      { wide: true },
    )
    expect(buttons[0].tooltip).toBe('Longer help')
    expect(buttons[0].iconOnly).toBe(false)
  })

  it('the compact state stays visible: own badge, else the short (...) part of the label', () => {
    const { buttons } = planHeaderActions(
      [
        act('Status Check (0/1) → Move on'),
        act('Check incomplete (3)'),
        act('Quotation'),
        act('Long (not a short state)'),
        act('Own', { badge: '2/5' }),
      ],
      { wide: false },
    )
    expect(buttons.map((b) => b.badge)).toEqual(['0/1', '3', undefined])
    expect(
      actionBadge(act('Long (not a short state)'), 'Long (not a short state)'),
    ).toBeUndefined()
    expect(actionBadge(act('Own', { badge: '2/5' }), 'Own')).toBe('2/5')
    expect(actionBadge(act('Own', { badge: 7 }), 'Own')).toBe('7')
  })

  it('theme and variant colour the button; unknown values are dropped, the default look stays', () => {
    const { buttons } = planHeaderActions(
      [
        act('Check missing (2)', { theme: 'red', variant: 'solid' }),
        act('Odd', { theme: 'purple', variant: 'bold' }),
        act('Plain'),
      ],
      { wide: true },
    )
    expect(buttons.map((b) => [b.theme, b.variant])).toEqual([
      ['red', 'solid'],
      [undefined, undefined],
      [undefined, undefined],
    ])
  })

  it('theme and variant also reach the menu entries', () => {
    const { menu } = planHeaderActions(
      [act('A'), act('B'), act('C'), act('Warn', { theme: 'red' })],
      { wide: false },
    )
    expect(menu[0].theme).toBe('red')
  })

  it('a missing or odd action list and entries do not throw', () => {
    expect(planHeaderActions(undefined, { wide: true })).toEqual({
      buttons: [],
      menu: [],
    })
    expect(planHeaderActions([null, {}], { wide: false }).buttons).toHaveLength(
      1,
    )
  })

  it('the wide breakpoint is 1600 px', () => {
    expect(WIDE_HEADER_MIN_WIDTH).toBe(1600)
  })
})

describe('planGroupButton', () => {
  it('uses buttonIcon, else the fallback list icon; icon-only when narrow', () => {
    expect(
      planGroupButton(
        { buttonLabel: 'More', buttonIcon: 'lucide-star' },
        { wide: true },
      ),
    ).toEqual({
      label: 'More',
      icon: 'lucide-star',
      tooltip: 'More',
      iconOnly: false,
    })
    expect(
      planGroupButton({ buttonLabel: 'Tools' }, { wide: false }),
    ).toMatchObject({
      icon: 'lucide-list',
      iconOnly: true,
    })
  })

  it('does not throw without an action', () => {
    expect(planGroupButton(undefined, { wide: true }).icon).toBe('lucide-list')
  })
})
