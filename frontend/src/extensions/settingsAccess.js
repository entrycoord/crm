// Which built-in Settings pages the user may see (plan Q6: a user without manager rights sees no
// Settings page except his own). The server decides from the permissions of the doctypes behind
// each page (`crm.utils.settings_pages.collect_settings_access`, boot key `settings_access`); it
// is the permission, not a role name, so a Custom DocPerm hides a page as well.

// The pages that belong to the user himself; mirrors PERSONAL_PAGES of the server (a test keeps both in step)
export const PERSONAL_SETTINGS_PAGES = ['Profile', 'Preferences']

// `fallback()` answers for a key the server did not list (an older boot, or the boot failed):
// the personal pages stay open, the others follow the role check the dialog used before.
export function settingsPageAllowed(
  key,
  fallback,
  access = window.settings_access,
) {
  if (access && typeof access === 'object' && key in access) {
    return Boolean(access[key])
  }
  if (PERSONAL_SETTINGS_PAGES.includes(key)) return true
  return Boolean(fallback())
}
