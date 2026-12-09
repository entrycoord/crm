/**
 * Where the workflow canvas starts (WorkflowFlow.vue). A long flow cannot be shown whole at a readable zoom, so the
 * first view is the START of the flow: the left edge of the flow sits at the left padding and the vertical position
 * follows the nodes that are really inside the first view (a flow whose branches rise far above the start row used to
 * open on an empty canvas with the start row cut by the bottom edge).
 *
 * nodes: [{ x, y, width, height }] in flow coordinates; pane: { width, height } in px; zoom: the zoom the canvas opens at.
 * Returns the { x, y } of the viewport (what the canvas' setViewport takes).
 */
export function planInitialViewport(nodes, pane, zoom, padding) {
  const left = Math.min(...nodes.map((node) => node.x))
  const visibleWidth = (pane.width - padding * 2) / zoom
  const inView = nodes.filter((node) => node.x < left + visibleWidth)
  const shown = inView.length ? inView : nodes
  const top = Math.min(...shown.map((node) => node.y))
  const bottom = Math.max(...shown.map((node) => node.y + node.height))
  const free = pane.height - (bottom - top) * zoom
  return {
    x: padding - left * zoom,
    // centred when there is room, else top-aligned with the padding
    y: (free > padding * 2 ? free / 2 : padding) - top * zoom,
  }
}

/**
 * Lowest zoom of the workflow canvas. "Show the whole flow" fits the flow into the pane whatever its length, so this is
 * an overview floor, far below the readable size the canvas opens at: the 10-step follow-up flow with its open-arm
 * gaps is about 4500 px wide and needs ~0.22 in a 1440 px window and ~0.07 on a 390 px phone (the old floor of 0.3 cut both ends of it).
 */
export const MIN_ZOOM = 0.05
