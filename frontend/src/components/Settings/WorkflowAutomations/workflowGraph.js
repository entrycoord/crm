import {
  actionSchema,
  aliasTargets,
  capabilitiesFor,
  eventLabel as registeredEventLabel,
  relationshipDefinition,
} from './workflowCapabilities'
import { TRIGGER_STYLE, stepIcon } from './workflowIcons'
import {
  cardLines,
  outlineItems,
  summaryFor,
  triggerLines,
} from './workflowSummaries'
import {
  armLabels,
  isBranching,
  layoutSteps,
  stepsBefore,
} from './workflowSteps'
import { stepIssue, triggerIssue } from './workflowValidation'
export { workflowEdges } from './workflowEdges'
import { triggerDefinition } from './workflowTriggers'

export function workflowNodes(doc, errors = {}) {
  const actions = doc.actions || []
  const tails = tailIds(actions)
  const ctx = summaryContext(doc)
  return [
    triggerNode(doc, ctx),
    ...layoutSteps(actions).map(({ node, position }) =>
      stepNode(node, position, errors, tails, ctx),
    ),
  ]
}

/**
 * The flow as the overview lists it: the trigger with every line it has, then the numbered
 * steps. `doc.actions` is the step tree, as for `workflowNodes`.
 */
export function workflowOutline(doc) {
  const ctx = summaryContext(doc)
  const { data } = triggerNode(doc, ctx)
  return {
    trigger: { ...data, lines: doc.trigger_type ? triggerLines(doc, ctx) : [] },
    items: outlineItems(doc.actions || [], ctx),
  }
}

/**
 * What a summary needs from outside the step: the registry's action and event names and the
 * field labels of the DocType the step acts on. Each lookup is allowed to find nothing (the
 * registry may still be loading, or a field may be gone); the summary copes with that.
 */
export function summaryContext(doc) {
  const relationships = parseRelationships(doc.relationships)
  const targets = (step) =>
    aliasTargets(
      doc.document_type,
      relationships,
      stepsBefore(doc.actions || [], step),
    )
  return {
    actionSchema: (actionType) => actionSchema(null, actionType),
    eventLabel: (name) => registeredEventLabel(name),
    targetDoctype: (step) => {
      if (!step?.target || step.target === 'trigger') return doc.document_type
      return targets(step).find((target) => target.alias === step.target)
        ?.doctype
    },
    fieldLabel: (doctype, fieldname) =>
      (capabilitiesFor(doctype)?.fields || []).find(
        (field) => field.fieldname === fieldname,
      )?.label || null,
    hasFields: (doctype) => Boolean(capabilitiesFor(doctype)?.fields?.length),
    relationshipLabel: (doctype, relationship) =>
      relationshipDefinition(doctype, relationship)?.label || null,
  }
}

function parseRelationships(value) {
  if (Array.isArray(value)) return value
  try {
    const parsed = JSON.parse(value || '[]')
    return Array.isArray(parsed) ? parsed : []
  } catch {
    return []
  }
}

/** Ids that end a chain - only those grow the flow, so only those offer an add button. */
function tailIds(nodes, ids = new Set()) {
  const tail = nodes[nodes.length - 1]
  if (tail) ids.add(tail._id)
  nodes.forEach((node) => {
    if (!isBranching(node)) return
    tailIds(node.children.If, ids)
    tailIds(node.children.Else, ids)
  })
  return ids
}

/** An arm only needs its own button while it is empty - after that its last step has one. */
function openArms(node) {
  if (!isBranching(node)) return null
  const labels = armLabels(node)
  return ['If', 'Else']
    .filter((arm) => !node.children[arm].length)
    .map((arm) => ({ branch: arm, label: labels[arm] }))
}

function triggerNode(doc, ctx) {
  const trigger = triggerDefinition(doc)
  const lines = triggerLines(doc, ctx)
  return {
    id: 'trigger',
    type: 'automation',
    position: { x: 0, y: 0 },
    data: {
      ...TRIGGER_STYLE,
      ...(trigger || {}),
      isTrigger: true,
      empty: !doc.trigger_type,
      kicker: __('Trigger'),
      label: trigger?.label || __('Start from scratch'),
      detail: doc.trigger_type ? lines.join(' · ') : __('Pick initial trigger'),
      lines: cardLines(doc.trigger_type ? lines : []),
      summary: [trigger?.label, ...lines].filter(Boolean).join('\n'),
      incomplete: triggerIssue(doc),
    },
  }
}

/**
 * How a step reads on a card: its icon, its kind, a title in plain words and up to three short
 * lines (`lines`; `summary` is the complete text for the tooltip). `notice` is set when the step
 * could not be described fully, `stepKey` is the author's name for the step.
 */
export function stepPresentation(node, ctx = {}) {
  const { title, lines, notice, full } = summaryFor(node, ctx)
  return {
    ...stepIcon(node),
    kicker: stepKicker(node),
    label: title,
    detail: lines.join(' · '),
    lines: cardLines(lines),
    summary: full,
    notice,
    stepKey: node.step_key || '',
  }
}

function stepNode(node, position, errors, tails = new Set(), ctx = {}) {
  const arms = openArms(node)
  return {
    id: node._id,
    type: 'automation',
    position,
    data: {
      step: node,
      ...stepPresentation(node, ctx),
      branching: isBranching(node),
      arms,
      // Continuing past a branch only makes sense once both arms lead somewhere.
      canContinue: isBranching(node) && tails.has(node._id) && !arms.length,
      last: tails.has(node._id),
      error: Boolean(errors[node._id]?.length),
      incomplete: stepIssue(node),
    },
  }
}

export function stepKicker(node) {
  if (node.step_type === 'If') return __('Condition')
  if (node.step_type === 'WaitForEvent') return __('Wait for')
  if (node.step_type === 'Wait') return __('Wait')
  return node.target && node.target !== 'trigger'
    ? __('Action on {0}', [node.target])
    : __('Action')
}
