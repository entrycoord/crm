// Which tabs of a record page stay in the bar and which go to its "…" menu (RecordTabs.vue).
// Pure: the component measures, this decides.

/**
 * @param {number[]} widths   natural width of every tab, in order
 * @param {object}   options
 * @param {number}   options.available    width of the bar's content box
 * @param {number}   options.gap          space between two tabs
 * @param {number}   options.moreWidth    width of the "…" button (gap not included)
 * @param {number}   options.activeIndex  index of the selected tab (always stays visible), -1 for none
 * @returns {{ visible: number[], overflow: number[] }} indices; `visible` is in display order. An active tab that
 *   would not fit takes the place of the last tab that does, so the selected tab is never hidden in the menu.
 */
export function planTabOverflow(
  widths,
  { available, gap, moreWidth, activeIndex = -1 },
) {
  const count = widths.length
  const all = widths.map((_, index) => index)
  const sum = (indices) =>
    indices.reduce((total, index) => total + widths[index], 0) +
    Math.max(indices.length - 1, 0) * gap
  if (!count || !(available > 0) || sum(all) <= available) {
    return { visible: all, overflow: [] }
  }

  // not everything fits: the "…" button takes its room first
  const room = available - moreWidth - gap
  const active = activeIndex >= 0 && activeIndex < count ? activeIndex : -1
  let visible = []
  for (let index = 0; index < count; index++) {
    if (index === active) continue
    const next = [...visible, index]
    const withActive = active >= 0 ? [...next, active] : next
    if (sum(withActive) > room) break
    visible = next
  }
  if (active >= 0) {
    // keep the original order when the active tab fits in its own place
    visible = visible.some((index) => index > active)
      ? [...visible, active].sort((a, b) => a - b)
      : [...visible, active]
  }
  // nothing fits at all (a very narrow bar): at least the active (or first) tab stays
  if (!visible.length) visible = [active >= 0 ? active : 0]
  const overflow = all.filter((index) => !visible.includes(index))
  return { visible, overflow }
}
