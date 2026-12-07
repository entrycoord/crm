import { spriteIcon } from '@/utils/spriteIcon'
import { addRecordTabs, readRecordTabs } from '@/extensions/recordTabs'

// The `value` of every tab the Lead and Deal pages have themselves; an extension tab may not take one
export const BUILT_IN_RECORD_TAB_VALUES = [
  'activity',
  'emails',
  'comments',
  'data',
  'calls',
  'tasks',
  'notes',
  'attachments',
  'whatsapp',
  'quotations',
]

// window.extensions does not change after the boot, so it is read (and its problems warned
// about) once, not on every recompute of the tabs
let extensionTabs = null

// The tabs of a Lead / Deal page plus the extension tabs registered for that doctype
export function withExtensionTabs(tabs, doctype) {
  extensionTabs ??= readRecordTabs(BUILT_IN_RECORD_TAB_VALUES)
  return addRecordTabs(tabs, extensionTabs, doctype, {
    label: __,
    icon: spriteIcon,
  })
}
