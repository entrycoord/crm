import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'
import {
  ARM_CONTROL_WIDTH,
  CARD_WIDTH,
  layoutSteps,
  newStep,
} from '../../src/components/Settings/WorkflowAutomations/workflowSteps'
import { workflowEdges } from '../../src/components/Settings/WorkflowAutomations/workflowEdges'

const DIR = path.resolve(
  import.meta.dirname,
  '../../src/components/Settings/WorkflowAutomations',
)
const read = (file) => fs.readFileSync(path.join(DIR, file), 'utf8')

const gapAfter = (tree, index) => {
  const placed = layoutSteps(tree)
  return placed[index + 1].position.x - placed[index].position.x - CARD_WIDTH
}

describe('room for the add buttons of an empty arm', () => {
  it('leaves a gap the buttons fit in after a wait with empty arms', () => {
    const wait = newStep({ step_type: 'WaitForEvent' })
    const next = newStep({ step_type: 'If' })

    expect(gapAfter([wait, next], 0)).toBeGreaterThanOrEqual(
      12 + ARM_CONTROL_WIDTH,
    )
  })

  it('also when only one arm is empty', () => {
    const condition = newStep({ step_type: 'If' })
    condition.children.If.push(newStep())

    expect(gapAfter([condition], 0)).toBeGreaterThanOrEqual(
      12 + ARM_CONTROL_WIDTH,
    )
  })

  it('keeps the narrow gap where nothing hangs beside the card', () => {
    const condition = newStep({ step_type: 'If' })
    condition.children.If.push(newStep())
    condition.children.Else.push(newStep())

    expect(gapAfter([condition], 0)).toBeLessThan(100)
    expect(gapAfter([newStep(), newStep()], 0)).toBeLessThan(100)
  })

  it('WorkflowFlow.vue gives the buttons the width the layout reserves', () => {
    const flow = read('WorkflowFlow.vue')

    expect(flow).toContain(`w-[${ARM_CONTROL_WIDTH}px]`)
    expect(flow).toContain(`max-w-[${ARM_CONTROL_WIDTH}px]`)
  })

  it('the If button hangs above the edge, the Else button below it', () => {
    const flow = read('WorkflowFlow.vue')

    expect(flow).toContain("arm.branch === 'Else' ? 'top-[80px]' : 'bottom-[72px]'")
  })
})

describe('two empty arms into the same next step', () => {
  it('draw one edge, not two labelled ones on top of each other', () => {
    const wait = newStep({ step_type: 'WaitForEvent' })
    const next = newStep()

    const edges = workflowEdges([wait, next])
      .filter((edge) => edge.source === wait._id)
      .map(({ target, label }) => [target, label])

    expect(edges).toEqual([[next._id, null]])
  })

  it('keep their labels when the arms lead to different steps', () => {
    const wait = newStep({ step_type: 'WaitForEvent' })
    const matched = newStep()
    const timedOut = newStep()
    wait.children.If.push(matched)
    wait.children.Else.push(timedOut)

    const labels = workflowEdges([wait])
      .filter((edge) => edge.source === wait._id)
      .map(({ label }) => label)

    expect(labels).toHaveLength(2)
    expect(labels.every(Boolean)).toBe(true)
  })
})

describe('automation editor details', () => {
  it('the red star only marks an empty title, it never sits beside a saved one', () => {
    const builder = read('WorkflowAutomationBuilder.vue')

    expect(builder).toMatch(/<template v-if="!doc\.title">\s*<span[^>]*>\*<\/span/)
  })

  it('the inspector names the document type field in words', () => {
    const inspector = read('WorkflowAutomationInspector.vue')

    expect(inspector).toContain(":label=\"__('Document Type')\"")
    expect(inspector).not.toContain("__('DocType')")
  })
})
