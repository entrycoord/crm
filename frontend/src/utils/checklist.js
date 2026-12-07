// Pure helpers of the Checklist field control (components/Controls/ChecklistControl.vue).
// Contract: .pi/feats/form-scripting/ui-actions-contract.md

/** True when an HTML note holds visible text (an editor's empty paragraph does not count). */
export function noteHasText(html) {
  if (typeof html !== 'string') return false
  return (
    html
      .replace(/<[^>]*>/g, '')
      .replace(/&nbsp;/g, ' ')
      .trim() !== ''
  )
}

/**
 * The rows the control draws, from the field value (an array of item objects).
 * Anything that is not an object with a text label is skipped, so a script that
 * passes a broken list gets fewer rows, never an error. `key` identifies the row
 * (`key`, else `name`, else the position).
 */
export function checklistRows(value) {
  if (!Array.isArray(value)) return []
  const rows = []
  value.forEach((item, index) => {
    if (!item || typeof item !== 'object') return
    const label = typeof item.label === 'string' ? item.label.trim() : ''
    if (!label) return
    const key = String(item.key ?? item.name ?? index)
    rows.push({
      key,
      index,
      label,
      checked: Boolean(item.checked),
      disabled: Boolean(item.disabled),
      icon: typeof item.icon === 'string' ? item.icon : '',
      iconTooltip: typeof item.iconTooltip === 'string' ? item.iconTooltip : '',
      description: typeof item.description === 'string' ? item.description : '',
      note: typeof item.note === 'string' ? item.note : '',
      noteEnabled: item.noteEnabled !== false && item.noteEnabled !== 0,
      hasNote: noteHasText(item.note),
    })
  })
  return rows
}

/**
 * A new items array with `patch` merged into the item at `index`. The other
 * keys of every item stay as the script gave them, so the script can keep its
 * own data (ids, snapshots) on the items.
 */
export function patchChecklistItem(value, index, patch) {
  if (!Array.isArray(value)) return []
  return value.map((item, i) =>
    i === index && item && typeof item === 'object'
      ? { ...item, ...patch }
      : item,
  )
}
