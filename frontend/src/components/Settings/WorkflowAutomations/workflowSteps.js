/**
 * Automation Flow steps are stored flat: a child row points at the `idx` of the `If` row it
 * belongs to (`parent_step`) and which arm it sits in (`branch`). The builder edits a tree
 * instead, and flattens it on save - that is what keeps `parent_step` pointing at an earlier
 * row and every branch child ordered after its `If`.
 */

/**
 * A card has a fixed size, so the layout can place it without measuring. `WorkflowFlow.vue`
 * sizes the card with exactly these numbers (a test reads its classes), so change them together.
 */
export const CARD_WIDTH = 236
export const CARD_HEIGHT = 128

// The canvas runs left to right: each step is a column, an If's arms split vertically. The
// column leaves room for the connector and the add button between two cards.
const COLUMN_WIDTH = CARD_WIDTH + 84
// An arm without a step offers an add button beside its If; that button (and the edge label next
// to it) needs its own room, or it ends up under the next card.
export const ARM_CONTROL_WIDTH = 208
const OPEN_ARM_GAP = ARM_CONTROL_WIDTH + 12
const ROW_PITCH = CARD_HEIGHT + 24

/**
 * A wait-for-event step is stored as two rows - the wait, then an `If` reading the outcome the
 * runner recorded. That second row is pure plumbing, so the builder shows one node with two
 * arms and writes the pair back out on save. Users never see or type this expression.
 */
export const EVENT_MATCHED =
  'context.get("event", {}).get("outcome") == "Matched"'

let uid = 0

/** Steps that own an If and an Else arm. */
export function isBranching(node) {
  return node?.step_type === 'If' || node?.step_type === 'WaitForEvent'
}

/** Units a Wait step counts in; the stored value is the identifier, never the translation. */
export const WAIT_UNITS = ['Seconds', 'Minutes', 'Hours', 'Days']

export function waitUnitChoices() {
  return WAIT_UNITS.map((value) => ({ label: __(value), value }))
}

export function unitLabel(unit) {
  return unit ? __(unit) : unit
}

/** "1 day", "4 days": a length of time as a phrase (the unit alone reads "Days" in Hungarian). */
export function durationText(value, unit) {
  const one = Number(value) === 1
  const phrases = {
    Seconds: one ? __('{0} second', [value]) : __('{0} seconds', [value]),
    Minutes: one ? __('{0} minute', [value]) : __('{0} minutes', [value]),
    Hours: one ? __('{0} hour', [value]) : __('{0} hours', [value]),
    Days: one ? __('{0} day', [value]) : __('{0} days', [value]),
  }
  return phrases[unit] || `${value} ${unitLabel(unit) || ''}`.trim()
}

export function armLabels(node) {
  return node?.step_type === 'WaitForEvent'
    ? { If: __('Event happened'), Else: __('Timed out') }
    : { If: __('True'), Else: __('False') }
}

function hasOpenArm(node) {
  return !node.children.If.length || !node.children.Else.length
}

function hasArms(node) {
  return Boolean(node.children?.If.length || node.children?.Else.length)
}

export function newStep(values = {}) {
  return {
    _id: `step-${++uid}`,
    doctype: 'Automation Action',
    step_type: 'Action',
    action_type: '',
    step_key: '',
    target: 'trigger',
    output_alias: '',
    params: '{}',
    step_condition: '',
    related_condition: '',
    children: { If: [], Else: [] },
    ...values,
  }
}

export function toTree(rows = []) {
  const nodes = rows.map((row) =>
    newStep({ ...row, children: { If: [], Else: [] } }),
  )
  const byIdx = new Map(
    nodes.map((node, index) => [rowIdx(rows[index], index), node]),
  )
  const roots = []
  nodes.forEach((node, index) => {
    const parent = rows[index].parent_step && byIdx.get(rows[index].parent_step)
    if (parent) parent.children[armOf(rows[index])].push(node)
    else roots.push(node)
  })
  collapseOutcomeSteps(roots)
  return roots
}

/** Fold each `If` that only reads a preceding wait's outcome back into that wait. */
function collapseOutcomeSteps(nodes) {
  for (let index = nodes.length - 1; index >= 0; index--) {
    const node = nodes[index]
    if (isBranching(node)) {
      collapseOutcomeSteps(node.children.If)
      collapseOutcomeSteps(node.children.Else)
    }
    const outcome = nodes[index + 1]
    if (!isOutcomeOf(node, outcome)) continue
    node.children = outcome.children
    node._outcomeKey = outcome.step_key
    nodes.splice(index + 1, 1)
  }
}

function isOutcomeOf(node, next) {
  return (
    node?.step_type === 'WaitForEvent' &&
    next?.step_type === 'If' &&
    next.step_condition === EVENT_MATCHED
  )
}

export function toRows(tree) {
  const rows = []
  appendRows(tree, rows, 0, '')
  return rows
}

/**
 * A step key names the step in run logs and in `context.steps.<key>`, so it has to exist and
 * be unique - but nobody should have to invent one. An untitled step gets a name from what it
 * does, and only shows up under Advanced for the rare case where it needs to be pinned.
 */
export function defaultStepKey(node, taken = new Set()) {
  const base = scrub(
    node.action_type || KEY_BASES[node.step_type] || node.step_type,
  )
  let key = base
  let suffix = 2
  while (taken.has(key)) key = `${base}_${suffix++}`
  return key
}

const KEY_BASES = {
  If: 'condition',
  Wait: 'wait',
  WaitForEvent: 'wait_for_event',
}

function scrub(text) {
  return String(text || 'step')
    .replace(/([a-z\d])([A-Z])/g, '$1_$2')
    .replace(/\W+/g, '_')
    .toLowerCase()
}

/**
 * Stamp the identity a save handed back onto the tree it came from. A step added in this
 * session has no key until `toRows` invents one, and the run trace is keyed by those names.
 */
export function adoptRowKeys(tree, rows) {
  takeRowKeys(tree, [...rows])
}

/** Walks the tree in the order `appendRows` wrote it, so rows line up with nodes. */
function takeRowKeys(nodes, queue) {
  nodes.forEach((node) => {
    const row = queue.shift()
    if (!row) return
    node.step_key = row.step_key
    node.idx = row.idx
    if (!isBranching(node) || !hasArms(node)) return
    if (node.step_type === 'WaitForEvent')
      node._outcomeKey = queue.shift()?.step_key
    takeRowKeys(node.children.If, queue)
    takeRowKeys(node.children.Else, queue)
  })
}

function appendRows(nodes, rows, parentIdx, branch, taken = new Set()) {
  nodes.forEach((node) => {
    const { children, ...row } = node
    delete row._id
    delete row._outcomeKey
    row.step_key = row.step_key || defaultStepKey(node, taken)
    taken.add(row.step_key)
    rows.push({
      ...row,
      idx: rows.length + 1,
      parent_step: parentIdx,
      branch: parentIdx ? branch : '',
    })
    let idx = rows.length
    if (!isBranching(node) || !hasArms(node)) return
    if (node.step_type === 'WaitForEvent') {
      const outcome = outcomeRow(
        node,
        rows.length + 1,
        parentIdx,
        branch,
        taken,
      )
      taken.add(outcome.step_key)
      rows.push(outcome)
      idx = rows.length
    }
    appendRows(children.If, rows, idx, 'If', taken)
    appendRows(children.Else, rows, idx, 'Else', taken)
  })
}

/** The `If` that turns a wait's recorded outcome into two arms. */
function outcomeRow(node, idx, parentIdx, branch, taken) {
  const key = node._outcomeKey || `${node.step_key || 'wait'}_outcome`
  return {
    doctype: 'Automation Action',
    step_type: 'If',
    step_key: taken.has(key) ? `${key}_2` : key,
    action_type: '',
    target: 'trigger',
    output_alias: '',
    params: '{}',
    step_condition: EVENT_MATCHED,
    related_condition: '',
    idx,
    parent_step: parentIdx,
    branch: parentIdx ? branch : '',
  }
}

/**
 * The node a flattened row (1-based `idx`) belongs to. Walks the tree in the order `appendRows`
 * writes it, so the outcome `If` a wait with arms gains on save resolves to that wait.
 */
export function nodeAtRow(tree, rowIndex) {
  return findRow(tree, { next: 1, target: rowIndex })
}

function findRow(nodes, cursor) {
  for (const node of nodes) {
    if (cursor.next++ === cursor.target) return node
    if (!isBranching(node) || !hasArms(node)) continue
    if (node.step_type === 'WaitForEvent' && cursor.next++ === cursor.target)
      return node
    const found =
      findRow(node.children.If, cursor) || findRow(node.children.Else, cursor)
    if (found) return found
  }
  return null
}

/** Depth-first list of every node with its canvas position. Unlike `toRows`, it has no outcome rows. */
export function layoutSteps(tree) {
  const placed = []
  place(tree, COLUMN_WIDTH, 0, placed, new Map())
  return placed
}

/**
 * Cards are one size, so an arm only needs as much room as the rows it and its own nested arms
 * take. `extent` is how far (centre to centre) a chain reaches above and below its row; an If
 * puts its arms apart by exactly that, so no two cards overlap however deep the branching goes.
 */
function place(nodes, x, y, placed, extents) {
  nodes.forEach((node) => {
    placed.push({ node, position: { x, y } })
    x += COLUMN_WIDTH
    if (!isBranching(node)) return
    if (hasOpenArm(node)) x += OPEN_ARM_GAP
    const { ifOffset, elseOffset } = armOffsets(node, extents)
    const ifEnd = place(node.children.If, x, y - ifOffset, placed, extents)
    const elseEnd = place(
      node.children.Else,
      x,
      y + elseOffset,
      placed,
      extents,
    )
    x = Math.max(ifEnd, elseEnd)
  })
  return x
}

/** How far above and below the If its two arms sit. */
function armOffsets(node, extents) {
  const above = chainExtent(node.children.If, extents)
  const below = chainExtent(node.children.Else, extents)
  return {
    ifOffset: Math.max(ROW_PITCH, above.down + ROW_PITCH / 2),
    elseOffset: Math.max(ROW_PITCH, below.up + ROW_PITCH / 2),
  }
}

function chainExtent(nodes, extents) {
  return nodes.reduce(
    (total, node) => {
      const own = nodeExtent(node, extents)
      return {
        up: Math.max(total.up, own.up),
        down: Math.max(total.down, own.down),
      }
    },
    { up: 0, down: 0 },
  )
}

function nodeExtent(node, extents) {
  if (!isBranching(node)) return { up: 0, down: 0 }
  if (extents.has(node)) return extents.get(node)
  const { ifOffset, elseOffset } = armOffsets(node, extents)
  const above = chainExtent(node.children.If, extents)
  const below = chainExtent(node.children.Else, extents)
  const extent = {
    up: node.children.If.length ? ifOffset + above.up : 0,
    down: node.children.Else.length ? elseOffset + below.down : 0,
  }
  extents.set(node, extent)
  return extent
}

/** The array a node lives in, so callers can insert a sibling or splice it out. */
export function listOf(tree, node) {
  if (tree.includes(node)) return tree
  for (const candidate of tree) {
    if (!isBranching(candidate)) continue
    const found =
      listOf(candidate.children.If, node) ||
      listOf(candidate.children.Else, node)
    if (found) return found
  }
  return null
}

export function removeStep(tree, nodeOrId) {
  const id = typeof nodeOrId === 'string' ? nodeOrId : nodeOrId?._id
  const node = layoutSteps(tree).find(({ node }) => node._id === id)?.node
  const list = node && listOf(tree, node)
  if (!list) return false
  list.splice(list.indexOf(node), 1)
  return true
}

export function insertAfter(tree, node, step) {
  const list = listOf(tree, node) || tree
  list.splice(list.indexOf(node) + 1, 0, step)
  return step
}

/** Steps that run before `node`, i.e. the ones whose outputs it may reference. */
export function stepsBefore(tree, node) {
  const earlier = []
  // A node that isn't in this tree has no earlier steps - never fall back to "all of them",
  // or the target picker would offer outputs that don't exist yet at that point in the run.
  return collectBefore(tree, node, earlier) ? earlier : []
}

function collectBefore(nodes, target, earlier) {
  for (const node of nodes) {
    if (node === target) return true
    earlier.push(node)
    if (!isBranching(node)) continue
    if (collectBefore(node.children.If, target, earlier)) return true
    if (collectBefore(node.children.Else, target, earlier)) return true
  }
  return false
}

function armOf(row) {
  return row.branch === 'Else' ? 'Else' : 'If'
}

function rowIdx(row, index) {
  return row.idx || index + 1
}
