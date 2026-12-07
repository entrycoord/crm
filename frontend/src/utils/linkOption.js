// search_link answers with a label and a description; for many doctypes the
// description only repeats the label ("ACME" / "ACME", "Name, Name; detail").
// Showing the repeat adds a second long line to every dropdown row.
export function dedupeDescription(label, value, description) {
  let text = (description || '').trim()
  if (!text) return ''
  const norm = (s) =>
    String(s ?? '')
      .trim()
      .toLowerCase()
  const known = [label, value].map(norm).filter(Boolean)

  if (known.includes(norm(text))) return ''

  for (const prefix of [label, value]) {
    if (!prefix) continue
    const lead = new RegExp(
      `^${escapeRegExp(String(prefix).trim())}\\s*[,;:\\-–·]\\s*`,
      'i',
    )
    if (lead.test(text)) {
      text = text.replace(lead, '').trim()
      break
    }
  }
  return known.includes(norm(text)) ? '' : text
}

function escapeRegExp(text) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
}
