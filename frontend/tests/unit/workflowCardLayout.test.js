import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import {
  CARD_HEIGHT,
  CARD_WIDTH,
  layoutSteps,
  newStep,
  toTree,
} from '../../src/components/Settings/WorkflowAutomations/workflowSteps'
import { MIN_ZOOM } from '../../src/utils/flowViewport'
import { FOLLOW_UP_FLOW } from '../helpers/followUpFlow'

const FLOW_SOURCE = fs.readFileSync(
  path.resolve(
    import.meta.dirname,
    '../../src/components/Settings/WorkflowAutomations/WorkflowFlow.vue',
  ),
  'utf8',
)

/** Pairs of cards whose rectangles overlap (touching edges do not count). */
function overlaps(tree) {
  const cards = layoutSteps(tree).map(({ node, position }) => ({
    id: node._id,
    left: position.x,
    top: position.y,
  }))
  const found = []
  cards.forEach((a, i) =>
    cards.slice(i + 1).forEach((b) => {
      const apart =
        a.left + CARD_WIDTH <= b.left ||
        b.left + CARD_WIDTH <= a.left ||
        a.top + CARD_HEIGHT <= b.top ||
        b.top + CARD_HEIGHT <= a.top
      if (!apart) found.push([a.id, b.id])
    }),
  )
  return found
}

function branch(ifArm = [], elseArm = [], type = 'If') {
  const node = newStep({ step_type: type })
  node.children.If.push(...ifArm)
  node.children.Else.push(...elseArm)
  return node
}

/** Every tree of the given depth: each If has a step, a nested If or nothing in each arm. */
function allTrees(depth) {
  if (!depth) return [[], [newStep()]]
  const inner = allTrees(depth - 1)
  const arms = [[], [newStep()], ...inner.filter((arm) => arm.length)]
  const trees = []
  arms.forEach((ifArm) =>
    arms.forEach((elseArm) => trees.push([branch(ifArm, elseArm)])),
  )
  return trees
}

describe('card size and layout agree', () => {
  it('WorkflowFlow.vue sizes the card with the layout constants', () => {
    expect(FLOW_SOURCE).toContain(`h-[${CARD_HEIGHT}px] w-[${CARD_WIDTH}px]`)
    expect(FLOW_SOURCE).toContain(`relative w-[${CARD_WIDTH}px] shrink-0`)
  })

  it('opens at a readable zoom (0.9) and lets the user zoom out further (0.05, an overview floor)', () => {
    expect(FLOW_SOURCE).toContain('const READABLE_ZOOM = 0.9')
    expect(FLOW_SOURCE).toContain('minZoom: READABLE_ZOOM')
    expect(FLOW_SOURCE).toContain("import { MIN_ZOOM, planInitialViewport } from '@/utils/flowViewport'")
    expect(FLOW_SOURCE).toContain(':min-zoom="MIN_ZOOM"')
  })
})

describe('"show the whole flow"', () => {
  it('fits the 10-step follow-up flow whole into the editor pane at 390, 1440 and 1920 (zoom floor not hit)', () => {
    const cards = layoutSteps(toTree(FOLLOW_UP_FLOW))
    const left = Math.min(...cards.map(({ position }) => position.x))
    const right = Math.max(...cards.map(({ position }) => position.x)) + CARD_WIDTH
    // the editor pane is ~1136 px wide at 1440 and ~1500 px at 1920; fitView pads 8 % on each side
    for (const pane of [340, 1136, 1500]) {
      const zoom = pane / ((right - left) * 1.16)
      expect(zoom).toBeGreaterThanOrEqual(MIN_ZOOM)
    }
  })
})

describe('no two cards overlap', () => {
  it('on the 10-step follow-up flow', () => {
    const tree = toTree(FOLLOW_UP_FLOW)

    expect(layoutSteps(tree)).toHaveLength(10)
    expect(overlaps(tree)).toEqual([])
  })

  it('on a sequence of ten steps', () => {
    const tree = Array.from({ length: 10 }, () => newStep())

    expect(overlaps(tree)).toEqual([])
  })

  it('on every branching shape up to three levels deep', () => {
    const trees = allTrees(3)

    expect(trees.length).toBeGreaterThan(100)
    trees.forEach((tree) => expect(overlaps(tree)).toEqual([]))
  })

  it('with steps after a branch and a wait-for-event in the middle', () => {
    const nested = branch(
      [newStep(), branch([newStep()], [newStep()])],
      [newStep()],
    )
    const tree = [newStep(), branch([], [nested], 'WaitForEvent'), newStep()]

    expect(overlaps(tree)).toEqual([])
  })
})
