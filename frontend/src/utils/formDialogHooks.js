// The hooks of formDialog that react to what the user does (contract:
// .pi/feats/form-scripting/ui-actions-contract.md, section 1b). Pure functions: the dialog
// component only wires them. A script that throws here must never trap the user or break the
// dialog, so every hook runs guarded and a failure is a console warning.

function warn(what, error) {
  console.warn(`formDialog: ${what} failed`, error)
}

/** A copy of the dialog data to compare with later (shallow: the controls emit new values). */
export function snapshot(data) {
  return { ...data }
}

function sameValue(a, b) {
  if (a === b) return true
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    try {
      return JSON.stringify(a) === JSON.stringify(b)
    } catch {
      return false
    }
  }
  return false
}

/** The fieldnames whose value differs between two snapshots, in the order of `next`, then the removed ones. */
export function changedFields(previous, next) {
  const names = [...new Set([...Object.keys(next), ...Object.keys(previous)])]
  return names.filter((name) => !sameValue(previous[name], next[name]))
}

/**
 * `disabled` of an action: a boolean, or a function of the current data (the dialog evaluates it
 * again whenever the data changes). A function that throws leaves the button enabled and warns:
 * the click handler validates on its own, a broken predicate must not lock the dialog.
 */
export function resolveDisabled(disabled, data) {
  if (typeof disabled !== 'function') return Boolean(disabled)
  try {
    return Boolean(disabled({ ...data }))
  } catch (error) {
    warn('action disabled()', error)
    return false
  }
}

/**
 * May the dialog close because the user pressed X, Escape, clicked outside or Cancel?
 * `confirmClose(data, dialog)` returns false (or a promise of false) to keep it open, e.g. after
 * asking about unsaved input. Anything else, no hook, or a hook that throws, lets it close.
 */
export async function mayClose(confirmClose, data, dialog) {
  if (typeof confirmClose !== 'function') return true
  try {
    return (await confirmClose({ ...data }, dialog)) !== false
  } catch (error) {
    warn('confirmClose()', error)
    return true
  }
}

/**
 * Calls the change callbacks for every field that changed: the dialog's `onChange` and the
 * `onChange` of the field itself. Both receive `{ fieldname, value, previous, data, dialog }`.
 * A callback that throws (or rejects) is a warning; the others still run.
 */
export function notifyFieldChanges({
  names,
  previous,
  next,
  fieldOf,
  onChange,
  dialog,
}) {
  for (const fieldname of names) {
    const event = {
      fieldname,
      value: next[fieldname],
      previous: previous[fieldname],
      data: { ...next },
      dialog,
    }
    for (const callback of [onChange, fieldOf(fieldname)?.onChange]) {
      if (typeof callback !== 'function') continue
      try {
        const result = callback(event)
        if (result && typeof result.catch === 'function') {
          result.catch((error) => warn(`onChange(${fieldname})`, error))
        }
      } catch (error) {
        warn(`onChange(${fieldname})`, error)
      }
    }
  }
}
