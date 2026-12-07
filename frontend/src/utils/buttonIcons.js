// Every button with a caption shows an icon (rule 14). Buttons written in a template carry a literal
// `iconLeft="lucide-..."`; buttons built at runtime (Form Script actions, formDialog actions) that come
// without an icon get the one of this table, looked up by the English label (the msgid, before translation).

export const FALLBACK_BUTTON_ICON = 'lucide-mouse-pointer-click'

export const BUTTON_ICONS = {
  add: 'lucide-plus',
  'add row': 'lucide-plus',
  'add tab': 'lucide-plus',
  'add sample data': 'lucide-database',
  apply: 'lucide-check',
  assign: 'lucide-user-plus',
  'assign to': 'lucide-user-plus',
  attach: 'lucide-paperclip',
  back: 'lucide-arrow-left',
  bcc: 'lucide-eye-off',
  cancel: 'lucide-x',
  capture: 'lucide-camera',
  cc: 'lucide-copy',
  copy: 'lucide-copy',
  change: 'lucide-pencil',
  'change password': 'lucide-key-round',
  'clear all filters': 'lucide-filter-x',
  'clear sort': 'lucide-x',
  close: 'lucide-x',
  comment: 'lucide-message-square',
  configure: 'lucide-settings',
  confirm: 'lucide-check',
  'connect account': 'lucide-link',
  'connect your email': 'lucide-mail',
  continue: 'lucide-arrow-right',
  convert: 'lucide-arrow-right-left',
  'convert to deal': 'lucide-arrow-right-left',
  create: 'lucide-plus',
  'create form': 'lucide-plus',
  'create lead': 'lucide-plus',
  'create new': 'lucide-plus',
  delete: 'lucide-trash-2',
  disable: 'lucide-power-off',
  discard: 'lucide-x',
  'discard changes': 'lucide-undo-2',
  done: 'lucide-check',
  duplicate: 'lucide-copy',
  edit: 'lucide-pencil',
  enable: 'lucide-power',
  'grant access': 'lucide-key-round',
  'i understand, add conditions': 'lucide-check',
  "i'll add leads later": 'lucide-clock',
  'hide details': 'lucide-chevron-up',
  'hide preview': 'lucide-eye-off',
  import: 'lucide-upload',
  'import leads': 'lucide-upload',
  'load more': 'lucide-chevrons-down',
  'login with different account': 'lucide-log-in',
  next: 'lucide-arrow-right',
  'not now': 'lucide-x',
  'or create leads manually': 'lucide-plus',
  'open nested conditions': 'lucide-braces',
  'preview again': 'lucide-eye',
  random: 'lucide-shuffle',
  remove: 'lucide-trash-2',
  'remove all': 'lucide-trash-2',
  reset: 'lucide-rotate-ccw',
  'reset all': 'lucide-rotate-ccw',
  retake: 'lucide-rotate-ccw',
  retry: 'lucide-refresh-cw',
  save: 'lucide-save',
  'save changes': 'lucide-save',
  send: 'lucide-send',
  'send feedback': 'lucide-send',
  'send invites': 'lucide-send',
  'send template': 'lucide-send',
  'set all as private': 'lucide-lock',
  'set all as public': 'lucide-globe',
  'set up later': 'lucide-clock',
  'show details': 'lucide-chevron-down',
  'show older emails': 'lucide-chevrons-down',
  'show preview': 'lucide-eye',
  skip: 'lucide-skip-forward',
  'skip all': 'lucide-skip-forward',
  'skip for now': 'lucide-skip-forward',
  'skip setup': 'lucide-skip-forward',
  'start over': 'lucide-rotate-ccw',
  submit: 'lucide-check',
  'switch camera': 'lucide-switch-camera',
  'sync now': 'lucide-refresh-cw',
  update: 'lucide-check',
  'select all': 'lucide-check-check',
  'update account': 'lucide-check',
  'update configuration': 'lucide-settings',
  'update records': 'lucide-check',
  upload: 'lucide-upload',
}

function normalizeLabel(label) {
  if (typeof label !== 'string') return ''
  return label
    .trim()
    .replace(/\{\d+\}/g, '') // "Add ({0})" -> "Add ()"
    .replace(/\(\s*\)/g, '')
    .replace(/[….:!]+$/u, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toLowerCase()
}

/** The table icon of an English label, or '' when the label is not in the table. */
export function iconForLabel(label) {
  return BUTTON_ICONS[normalizeLabel(label)] || ''
}

/**
 * The icon a runtime-built button shows: the one the author gave, else the table icon of the label,
 * else the fallback. An icon name the sprite does not know renders as an empty slot, never an error.
 */
export function resolveButtonIcon(
  icon,
  label,
  fallback = FALLBACK_BUTTON_ICON,
) {
  if (icon) return icon
  return iconForLabel(label) || fallback
}
