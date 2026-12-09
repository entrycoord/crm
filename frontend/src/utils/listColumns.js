// A list's saved column widths are fixed (the status column is 8rem), but status names are data:
// a longer one ("Megrendelés lett") was cut to "Megrendelés l…". The status column is widened to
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
