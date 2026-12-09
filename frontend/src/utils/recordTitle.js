/**
 * What a Lead or Deal is called. The server hands over the chain (boot key `record_title_fields`:
 * the doctype's title field, its search fields, then generic defaults); each entry is one field or
 * several joined by a space. The first entry with a value wins, the record id is the last resort.
 * A Deal made from a Lead without an Organization is then named after its lead, not its id.
 */
export function recordTitle(doc, doctype, titleField = '', fallback = '') {
  const chain = window.record_title_fields?.[doctype] || [
    [titleField || 'name'],
  ]
  for (const group of chain) {
    const text = group
      .map((field) => String(doc?.[field] ?? '').trim())
      .filter(Boolean)
      .join(' ')
    if (text) return text
  }
  return fallback || doc?.name || ''
}
