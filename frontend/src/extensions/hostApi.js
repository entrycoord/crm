// Contract between the CRM (host) and the bundles that other apps load into it
// (Settings pages and record tabs). Pure constants, no imports, so tests,
// the guard and the docs can read them without loading the SPA.
// Documentation: ./README.md

// Bump when `ctx` or the registration shape changes in a way old bundles cannot follow.
// A bundle built for a NEWER contract than this one is refused with a message
// (the page shows an error card, the rest of the CRM keeps working).
export const EXTENSION_CONTRACT_VERSION = 1

// Names a bundle may import from 'frappe-ui' (its build maps the package to
// `window.crmExtensionHost.frappeUi`). Curated on purpose: a namespace export of the
// whole package would keep all of frappe-ui in the CRM bundle. Link / Autocomplete /
// Checklist / TextEditor are NOT here: they come as `ctx.components`, because the CRM
// carries fixes in them (no sideways scroll, translated status labels, compact editor).
export const HOST_FRAPPE_UI_NAMES = [
  'Badge',
  'Button',
  'Dialog',
  'Dropdown',
  'ErrorMessage',
  'FormControl',
  'LoadingIndicator',
  'Popover',
  'Switch',
  'TextInput',
  'Tooltip',
  'toast',
]

// Keys of `ctx.components` (the CRM's own, fixed versions of the form controls).
export const HOST_COMPONENT_NAMES = [
  'Autocomplete',
  'Button',
  'Checklist',
  'Dialog',
  'Link',
  'TextEditor',
]

// Sidebar groups of the Settings dialog a page may join (same list as the server).
export const SETTINGS_GROUPS = [
  'user',
  'system',
  'email',
  'automation',
  'customization',
  'integrations',
]
export const DEFAULT_SETTINGS_GROUP = 'customization'
export const DEFAULT_SETTINGS_ICON = 'puzzle'

// Doctypes whose record page can take extra tabs (hook `crm_record_tabs`) and the icon of a tab
// that names none (same list as the server).
export const RECORD_TAB_DOCTYPES = ['CRM Lead', 'CRM Deal', 'Contact']
// a tab that names no doctypes: the records of the sales process only
export const DEFAULT_RECORD_TAB_DOCTYPES = ['CRM Lead', 'CRM Deal']
export const DEFAULT_RECORD_TAB_ICON = 'puzzle'
