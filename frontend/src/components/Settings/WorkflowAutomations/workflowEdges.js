import { armLabels, isBranching } from './workflowSteps'

export function workflowEdges(actions = []) {
  const edges = []
  appendEdges(actions, [{ id: 'trigger', label: null }], edges)
  return withoutTwins(edges)
}

/**
 * Two empty arms both lead on to the step after the branch. Two labelled edges between the same
 * cards would be drawn on top of each other, so they become the one unlabelled edge they are.
 */
function withoutTwins(edges) {
  const pairs = new Map()
  edges.forEach((item) => {
    const key = `${item.source}->${item.target}`
    pairs.set(key, [...(pairs.get(key) || []), item])
  })
  return [...pairs.values()].map((twins) =>
    twins.length === 1 ? twins[0] : edge(twins[0].source, twins[0].target, null),
  )
}

function appendEdges(nodes, sources, edges) {
  let tails = sources
  nodes.forEach((node) => {
    connectSources(tails, node._id, edges)
    tails = isBranching(node)
      ? appendBranchEdges(node, edges)
      : [{ id: node._id, label: null }]
  })
  return tails
}

function connectSources(sources, target, edges) {
  sources.forEach(({ id, label }) => edges.push(edge(id, target, label)))
}

function appendBranchEdges(node, edges) {
  const labels = armLabels(node)
  return ['If', 'Else'].flatMap((branch) =>
    appendEdges(
      node.children[branch],
      [{ id: node._id, label: labels[branch] }],
      edges,
    ),
  )
}

function edge(source, target, label) {
  return {
    id: `${source}->${target}:${label || ''}`,
    source,
    target,
    sourceHandle: 'output',
    targetHandle: 'input',
    label,
    // vue-flow reads the connection out as "Edge from step-1 to step-2" otherwise
    ariaLabel: __('Connection to the next step'),
    type: 'bezier',
    labelBgPadding: [14, 2],
    labelBgBorderRadius: 6,
    style: { stroke: '#4E4E4E', strokeWidth: 1 },
  }
}
