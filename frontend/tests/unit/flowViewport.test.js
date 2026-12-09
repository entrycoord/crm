import { describe, expect, it } from 'vitest'
import { MIN_ZOOM, planInitialViewport } from '@/utils/flowViewport'

const node = (x, y) => ({ x, y, width: 236, height: 128 })
const PAD = 48

describe('planInitialViewport', () => {
  it('a long flow with branches far above the start row: the start row is in view, not cut by the bottom edge', () => {
    // the 10-step follow-up flow: start row at y 0, branches up to y -532, 3500 px wide
    const nodes = [0, 320, 640, 960]
      .map((x) => node(x, 0))
      .concat([
        node(1280, -152),
        node(1600, -380),
        node(1920, -532),
        node(3200, -152),
      ])
    const pane = { width: 726, height: 602 }
    const zoom = 0.9
    const { x, y } = planInitialViewport(nodes, pane, zoom, PAD)
    expect(x).toBe(PAD) // left edge of the flow at the left padding
    // the start row (y 0..128) lies fully inside the pane
    expect(y).toBeGreaterThanOrEqual(0)
    expect(y + 128 * zoom).toBeLessThanOrEqual(pane.height)
  })

  it('the nodes of the first view decide the height, so the pane is never empty', () => {
    const nodes = [node(0, 0), node(320, 0), node(5000, -2000)]
    const { y } = planInitialViewport(
      nodes,
      { width: 726, height: 602 },
      1,
      PAD,
    )
    // far branch (y -2000) is outside the first view: it does not push the start row away
    expect(y).toBeCloseTo((602 - 128) / 2)
  })

  it('a first view taller than the pane is top-aligned with the padding', () => {
    const nodes = [node(0, 0), node(320, -900)]
    const { y } = planInitialViewport(
      nodes,
      { width: 726, height: 602 },
      1,
      PAD,
    )
    expect(y).toBe(PAD + 900)
  })

  it('a small flow is centred vertically', () => {
    const { y } = planInitialViewport(
      [node(0, 0)],
      { width: 726, height: 602 },
      1,
      PAD,
    )
    expect(y).toBeCloseTo((602 - 128) / 2)
  })
})

describe('MIN_ZOOM (the floor of "show the whole flow")', () => {
  it('lets the longest realistic flow fit whole into a laptop and a desktop pane', () => {
    // the 10-step follow-up flow with the open-arm gaps: ~4500 px wide; panes of the editor at 1440 and 1920
    const fitZoom = (flowWidth, paneWidth) => (paneWidth - 48 * 2) / flowWidth
    expect(fitZoom(4500, 1136)).toBeGreaterThanOrEqual(MIN_ZOOM)
    expect(fitZoom(4500, 1500)).toBeGreaterThanOrEqual(MIN_ZOOM)
    // a 390 px phone: the editor pane is ~340 px wide
    expect(fitZoom(4500, 340)).toBeGreaterThanOrEqual(MIN_ZOOM)
    // even a flow of 8000 px (twice the longest demo flow) still fits at 1440
    expect(fitZoom(8000, 1136)).toBeGreaterThanOrEqual(MIN_ZOOM)
  })

  it('stays below the readable first-view zoom so the overview really is an overview', () => {
    expect(MIN_ZOOM).toBeLessThan(0.3)
  })
})
