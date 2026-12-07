import { contextTranslation } from '@/translation'

// Status names are record names (and the IDs everything else points to), so they are
// translated only where that is unambiguous:
//   - a Translation record whose context is the status DocType translates ANY status name
//     (this is how an admin or the client data translates a custom status; the context
//     keeps it apart from other texts like "Open")
//   - the seeded vocabulary below is also translated without context (the shipped catalog)
// Never a custom name through the context-less catalog: a status that merely spells like
// some UI text stays as typed. The stored value is never changed, only the label.
const vocabulary = {
  'CRM Lead Status': ['New', 'Contacted', 'Nurture', 'Qualified', 'Converted', 'Unqualified', 'Junk'],
  'CRM Deal Status': ['Qualification', 'Demo/Making', 'Proposal/Quotation', 'Negotiation', 'Ready to Close', 'Won', 'Lost'],
  'CRM Communication Status': ['Open', 'Replied'],
}

export function isStatusFilter(doctype) {
  return Object.hasOwn(vocabulary, doctype)
}

export function statusFilterLabel(doctype, value, translate) {
  if (!isStatusFilter(doctype) || typeof value !== 'string' || !value) return value
  const byContext = contextTranslation(value, doctype)
  if (byContext) return byContext
  return vocabulary[doctype].includes(value) ? translate(value) : value
}

export function statusFilterOptions(doctype, rows, translate) {
  return rows.map((row) => ({
    label: statusFilterLabel(doctype, row.value, translate),
    value: row.value,
  }))
}

export function statusCommandOptions(field, options, translate) {
  if (field.fieldtype !== 'Link' || !isStatusFilter(field.options)) return options
  return options.map(option => ({
    ...option,
    label: statusFilterLabel(field.options, option.value, translate),
  }))
}
