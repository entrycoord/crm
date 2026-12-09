// A list's saved column widths are fixed (the status column is 8rem), but status names are data:
// a longer one ("Awaiting a reply") was cut to "Awaiting a r…". The status column is widened to
// fit the longest status name, up to a cap past which the cell truncates with its tooltip.
const CHAR_REM = 0.5
const CHROME_REM = 2.5
const MAX_REM = 14

export function fitStatusColumn(columns, statusNames) {
  const longest = Math.max(
    0,
    ...(statusNames || []).map((n) => String(n).length),
  )
  if (!longest) return columns
  const needed = Math.min(
    MAX_REM,
    Math.ceil((longest * CHAR_REM + CHROME_REM) * 2) / 2,
  )

  return columns.map((column) => {
    if (column.key !== 'status') return column
    const current = /^([\d.]+)rem$/.exec(String(column.width ?? ''))
    return current && Number(current[1]) < needed
      ? { ...column, width: `${needed}rem` }
      : column
  })
}

const REM_PX = 16
const MIN_FITTED_REM = 6
// Row chrome of a list (ListHeader / ListRow): the selection checkbox cell, `gap-4` between cells,
// `p-2` of the row and `sm:mx-5 mx-3` around it.
const CHECKBOX_PX = 14
const GAP_PX = 16
const ROW_PADDING_PX = 16
const SM_BREAKPOINT_PX = 640
// Cells that need little room (a row of avatars) give width up first, down to this many rem.
const LEAN_COLUMNS = { _assign: 7 }
// Cells that cannot be cut without losing the value (a status name, a phone number) keep theirs.
const KEEP_COLUMNS = ['status', 'mobile_no']

function widthPx(width) {
  const match = /^([\d.]+)(rem|px)$/.exec(String(width ?? ''))
  if (!match) return null
  return Number(match[1]) * (match[2] === 'rem' ? REM_PX : 1)
}

/**
 * The saved widths add up to more than the pane at 1440 px, which left the last column behind a
 * scrollbar nobody sees. The widest columns give up width, evenly (never below MIN_FITTED_REM, never
 * the `keep` columns), until the row fits the pane; the lean columns (avatars) go first. A narrower
 * table is left as saved. A shrunk column is a copy whose `source` is the saved column, so a resize
 * can still be written back.
 */
export function fitColumnsToWidth(
  columns,
  paneWidth,
  { selectable = false, keep = KEEP_COLUMNS, lean = LEAN_COLUMNS } = {},
) {
  if (!paneWidth || !columns?.length) return columns
  const cells = columns.length + (selectable ? 1 : 0)
  const margin = paneWidth >= SM_BREAKPOINT_PX ? 40 : 24
  const budget =
    paneWidth -
    margin -
    ROW_PADDING_PX -
    GAP_PX * (cells - 1) -
    (selectable ? CHECKBOX_PX : 0)

  const px = columns.map((column) => widthPx(column.width))
  if (px.some((value) => value === null)) return columns
  let excess = px.reduce((sum, value) => sum + value, 0) - budget
  if (excess <= 0) return columns

  // lean columns first: cut them (at most) to their own minimum
  const widths = [...px]
  columns.forEach((column, index) => {
    const min = lean[column.key] * REM_PX
    if (!min || excess <= 0 || px[index] <= min) return
    const cut = Math.min(excess, px[index] - min)
    widths[index] = px[index] - cut
    excess -= cut
  })

  const floor = MIN_FITTED_REM * REM_PX
  const shrinkable = columns
    .map((column, index) => ({ column, index, width: widths[index] }))
    .filter(
      ({ column, width }) =>
        !keep.includes(column.key) &&
        !lean[column.key] &&
        !String(column.width).endsWith('px') &&
        width > floor,
    )
    .sort((a, b) => b.width - a.width)

  // The widest n + 1 columns are cut down to one level; that level is the one whose cuts add up to
  // the excess, valid once it is not below the next column (or the floor). If even the floor does not
  // make the row fit, everything shrinkable goes to the floor.
  let level = excess > 0 ? floor : Infinity
  let sum = 0
  for (let n = 0; excess > 0 && n < shrinkable.length; n++) {
    sum += shrinkable[n].width
    const candidate = (sum - excess) / (n + 1)
    const lower =
      n + 1 < shrinkable.length
        ? Math.max(shrinkable[n + 1].width, floor)
        : floor
    if (candidate >= lower) {
      level = candidate
      break
    }
  }

  const fitted = new Map(
    shrinkable.map(({ index, width }) => [
      index,
      Math.min(width / REM_PX, Math.floor((Math.min(width, level) / REM_PX) * 4) / 4),
    ]),
  )
  columns.forEach((column, index) => {
    if (lean[column.key] && widths[index] < px[index])
      fitted.set(index, Math.floor((widths[index] / REM_PX) * 4) / 4)
  })
  return columns.map((column, index) => {
    if (!fitted.has(index)) return column
    const copy = { ...column, width: `${fitted.get(index)}rem` }
    Object.defineProperty(copy, 'source', { value: column })
    return copy
  })
}
