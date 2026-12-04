// Pure helpers that prefill a new call log (FCRM Settings "prefill_call_log"): the number of the
// record goes to the called side, the current user to the calling side, and an incoming call swaps
// the two sides. Tested in tests/unit/callLogPrefill.test.js.

export const CALL_TYPE = { OUTGOING: 'Outgoing', INCOMING: 'Incoming' }

// Outgoing: the user calls the number of the record. Incoming: the number of the record calls the user.
const SIDES = {
  [CALL_TYPE.OUTGOING]: { phoneField: 'to', userField: 'caller' },
  [CALL_TYPE.INCOMING]: { phoneField: 'from', userField: 'receiver' },
}

// The fieldnames of a Fields Layout (tabs > sections > columns > fields) that exist on the doctype.
// The server replaces each field it finds by its field object and leaves the name of a removed or
// renamed field as a plain string, so only objects count: a layout that still names a missing field
// has fewer fields.
export function layoutFieldnames(tabs) {
  const names = new Set()
  for (const tab of tabs || []) {
    // a layout without tabs is a list of sections
    const sections = tab?.sections || [tab]
    for (const section of sections) {
      for (const column of section?.columns || []) {
        for (const field of column?.fields || []) {
          if (field?.fieldname) names.add(field.fieldname)
        }
      }
    }
  }
  return names
}

// The number to call for a lead or deal: its mobile number, else its phone number.
export function recordPhone(record) {
  return (record?.mobile_no || record?.phone || '').trim()
}

/**
 * What to put in the fields of a new call log.
 *
 * `doc` is the current form data; `applied` is what an earlier call of this function put there
 * ({fieldname: value}). A field that still holds its applied value is cleared first, so a change
 * of the call type moves the number and the user to the other side, while anything typed by the
 * user stays. Only fields that are on the form and empty are filled.
 *
 * Returns { changes, applied, missing }: `changes` is {fieldname: value} to set ('' clears),
 * `applied` is the new applied map, `missing` lists the fields that are not on the form.
 */
export function callLogPrefill({ doc, applied = {}, fieldnames, phone, user }) {
  const current = { ...doc }
  const changes = {}
  for (const [field, value] of Object.entries(applied)) {
    if (current[field] === value) {
      current[field] = ''
      changes[field] = ''
    }
  }

  const missing = []
  const nextApplied = {}
  const fill = (field, value) => {
    if (!fieldnames.has(field)) {
      missing.push(field)
      return
    }
    if (!value || current[field]) return
    current[field] = value
    changes[field] = value
    nextApplied[field] = value
  }

  if (fieldnames.has('type') && !current.type) {
    current.type = CALL_TYPE.OUTGOING
    changes.type = CALL_TYPE.OUTGOING
  }
  const side = SIDES[current.type] || SIDES[CALL_TYPE.OUTGOING]
  fill(side.phoneField, phone)
  fill(side.userField, user)

  // a value that was cleared and set again to the same value is no change
  for (const [field, value] of Object.entries(changes)) {
    if (value === doc[field] || (!value && !doc[field])) delete changes[field]
  }
  return { changes, applied: nextApplied, missing }
}
