import { Button, Dialog } from 'frappe-ui'
import Autocomplete from '@/components/frappe-ui/Autocomplete.vue'
import ChecklistControl from '@/components/Controls/ChecklistControl.vue'
import Link from '@/components/Controls/Link.vue'
import TextEditorControl from '@/components/Controls/TextEditorControl.vue'

// `ctx.components`: the CRM's own controls with its fixes (no sideways scroll, translated
// status labels, icon rules, compact editor). The names are listed in hostApi.js
// (HOST_COMPONENT_NAMES); a test keeps both in step.
export const hostComponents = Object.freeze({
  Autocomplete,
  Button,
  Checklist: ChecklistControl,
  Dialog,
  Link,
  TextEditor: TextEditorControl,
})
