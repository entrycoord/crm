// Pure helpers of the Statuses settings page (no Vue, no network): what the merge dialog
// shows, how a dragged list becomes the order sent to the server, how a server message
// becomes a toast. Kept apart so they can be tested without the dialog.

const TAGS = /<[^>]*>/g

// The first message of a failed call without the HTML Frappe puts into it (`<strong>name</strong>`).
export function serverMessage(error, fallback = '') {
  const first = Array.isArray(error?.messages) ? error.messages[0] : null
  const text = String(first || error?.message || '')
    .replace(TAGS, '')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .trim()
  return text || fallback
}

export function orderedNames(statuses) {
  return (statuses || []).map((status) => status.name)
}

export function sameOrder(a, b) {
  return a.length === b.length && a.every((name, index) => name === b[index])
}

// The list after the item at `from` was dropped at `to` (a new array, the input stays).
export function movedList(list, from, to) {
  if (
    from === to ||
    from < 0 ||
    to < 0 ||
    from >= list.length ||
    to >= list.length
  ) {
    return [...list]
  }
  const next = [...list]
  const [item] = next.splice(from, 1)
  next.splice(to, 0, item)
  return next
}

// The first status is where every new record starts: a closed state cannot be it.
export function startingStatusProblem(statuses) {
  const first = (statuses || [])[0]
  return Boolean(first && ['Won', 'Lost'].includes(first.type))
}

// A status may be deleted only when nothing uses it and it is not the last one.
export function canDeleteStatus(status, statuses) {
  return Boolean(status) && status.used === 0 && (statuses || []).length > 1
}

// What the merge confirmation lists, from the answer of `get_merge_preview`.
// Missing or odd sections are empty, never an error: a dialog that cannot describe a
// merge must not break, it shows less (and the server still checks the number).
export function mergeReferences(preview) {
  const rows = (items) =>
    (Array.isArray(items) ? items : [])
      .filter((item) => item && item.count)
      .map((item) => ({
        key: `${item.doctype || ''}|${item.label || ''}`,
        label: item.label || item.doctype || '',
        count: Number(item.count) || 0,
        names: Array.isArray(item.names) ? item.names : [],
        more: Boolean(item.more),
      }))

  const records = rows(preview?.records)
  const extensions = rows(preview?.extensions)
  const textPlaces = rows(preview?.text_places)
  const views = Array.isArray(preview?.views) ? preview.views : []
  const translations = preview?.translations || {}

  return {
    records,
    extensions,
    textPlaces,
    views: views.map((view) => ({
      key: String(view.name),
      label: view.label || String(view.name),
      type: view.type || '',
    })),
    translations:
      (Number(translations.with_context) || 0) +
      (Number(translations.without_context) || 0),
    total: Number(preview?.total) || 0,
    hasUnchangedPlaces: textPlaces.length > 0,
  }
}

// "Won" → "Open" changes what the records mean (lost-reason rules, reports).
export function typeChange(preview) {
  const from = preview?.type
  const to = preview?.target?.type
  return from && to && from !== to ? { from, to } : null
}

const HINT_NAMES = 3

/**
 * A few names, then "+N" for the rest, so a count of 10 never reads as if the 3 names
 * shown were all of them. Empty when there are no names to show (e.g. a read-only user).
 */
export function referenceHint(names, count) {
  const shown = (Array.isArray(names) ? names : []).slice(0, HINT_NAMES)
  if (!shown.length) return ''
  const rest = Math.max((Number(count) || 0) - shown.length, 0)
  return rest ? `${shown.join(', ')} +${rest}` : shown.join(', ')
}
