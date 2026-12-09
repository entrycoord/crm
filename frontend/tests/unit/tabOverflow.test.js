import { describe, expect, it } from 'vitest'
import { planTabOverflow } from '@/utils/tabOverflow'

const opts = (extra = {}) => ({
  available: 500,
  gap: 20,
  moreWidth: 30,
  ...extra,
})

describe('planTabOverflow', () => {
  it('everything fits: no menu, all tabs in order', () => {
    expect(planTabOverflow([100, 100, 100], opts())).toEqual({
      visible: [0, 1, 2],
      overflow: [],
    })
  })

  it('not everything fits: the "…" button gets its room, the rest goes to the menu', () => {
    // 4 x 100 + 3 x 20 = 460 fits in 500, 5 x 100 + 4 x 20 = 580 does not;
    // room = 500 - 30 - 20 = 450 -> 4 tabs (460) are too many, 3 tabs (340) are fine
    const plan = planTabOverflow([100, 100, 100, 100, 100], opts())
    expect(plan.visible).toEqual([0, 1, 2])
    expect(plan.overflow).toEqual([3, 4])
  })

  it('the active tab never hides in the menu: it replaces the last tab that fits', () => {
    const plan = planTabOverflow(
      [100, 100, 100, 100, 100],
      opts({ activeIndex: 4 }),
    )
    expect(plan.visible).toEqual([0, 1, 4])
    expect(plan.overflow).toEqual([2, 3])
  })

  it('an active tab that fits in its place keeps the original order', () => {
    const plan = planTabOverflow(
      [100, 100, 100, 100, 100],
      opts({ activeIndex: 1 }),
    )
    expect(plan.visible).toEqual([0, 1, 2])
  })

  it('a very narrow bar still shows one tab', () => {
    expect(
      planTabOverflow([300, 300], opts({ available: 100 })).visible,
    ).toEqual([0])
    expect(
      planTabOverflow([300, 300], opts({ available: 100, activeIndex: 1 }))
        .visible,
    ).toEqual([1])
  })

  it('unknown width (not laid out yet) shows every tab', () => {
    expect(
      planTabOverflow([100, 100], opts({ available: 0 })).overflow,
    ).toEqual([])
    expect(planTabOverflow([], opts()).visible).toEqual([])
  })
})
