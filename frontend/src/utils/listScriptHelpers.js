import { createToast, scriptToast } from '@/utils/scriptToast'
import { renderFieldLayoutDialog } from '@/utils/renderFieldLayoutDialog'

// The helpers every list script gets, both in `setupList(context)` and in the
// context of a bulk action's `onClick(context)`: `toast`, `createToast` and
// `formDialog` (the same ones a form script has). Without `formDialog` a list
// script that opens a dialog (e.g. a bulk action asking for a reason) has
// nothing to open it with.
export function listScriptHelpers() {
  return {
    toast: scriptToast,
    createToast,
    formDialog: renderFieldLayoutDialog,
  }
}
