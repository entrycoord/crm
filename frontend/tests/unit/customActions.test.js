import { describe, expect, it } from 'vitest'
import {
  WIDE_HEADER_MIN_WIDTH,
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

  it('wide: every action is a button with icon and label, no menu', () => {
    const { buttons, menu } = planHeaderActions(actions, { wide: true })
    expect(labels(buttons)).toEqual(['Quotation', 'Stop follow-up', 'Save'])
    expect(buttons.every((b) => b.iconOnly === false)).toBe(true)
    expect(menu).toEqual([])
  })

  it('narrow: icon-only buttons with tooltip, secondary actions in the menu', () => {
    const { buttons, menu } = planHeaderActions(actions, { wide: false })
    expect(labels(buttons)).toEqual(['Quotation', 'Save'])
    expect(buttons.every((b) => b.iconOnly && b.tooltip === b.label)).toBe(true)
    expect(labels(menu)).toEqual(['Stop follow-up'])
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
    expect(buttons[0].tooltip).toBe('Longer help')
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
      [act('Warn', { theme: 'red', secondary: true })],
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
