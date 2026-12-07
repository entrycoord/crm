import { normalizeBundleUrl } from './bundleLoader'
import {
  DEFAULT_SETTINGS_GROUP,
  DEFAULT_SETTINGS_ICON,
  SETTINGS_GROUPS,
} from './hostApi'

const KEY = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/
const ICON = /^[a-z0-9][a-z0-9-]{0,63}$/

// One descriptor of `window.extensions.settings_pages` (the server already checked it;
// this is the second check in the browser) -> normalised page or { error }.
export function normalizeSettingsPage(raw) {
  if (!raw || typeof raw !== 'object')
    return { error: 'descriptor is not an object' }
  if (typeof raw.key !== 'string' || !KEY.test(raw.key)) {
    return { error: `invalid key ${JSON.stringify(raw.key)}` }
  }
  const label = typeof raw.label === 'string' ? raw.label.trim() : ''
  if (!label) return { error: `${raw.key}: label is missing` }
  const bundleUrl = normalizeBundleUrl(raw.bundle_url)
  if (!bundleUrl)
    return { error: `${raw.key}: bundle_url is missing or not allowed` }
  const contract = raw.contract === undefined ? 1 : raw.contract
  if (!Number.isInteger(contract) || contract < 1) {
    return { error: `${raw.key}: invalid contract` }
  }
  const icon =
    typeof raw.icon === 'string' && ICON.test(raw.icon.replace(/^lucide-/, ''))
      ? raw.icon.replace(/^lucide-/, '')
      : DEFAULT_SETTINGS_ICON
  return {
    page: {
      key: raw.key,
      label,
      icon,
      group: SETTINGS_GROUPS.includes(raw.group)
        ? raw.group
        : DEFAULT_SETTINGS_GROUP,
      bundleUrl,
      cssUrl: normalizeBundleUrl(raw.css_url) || '',
      contract,
    },
  }
}

// The Settings pages other apps registered, ready for the dialog. A broken descriptor,
// a duplicate key or a key that a built-in page already uses is skipped with a console
// warning; everything else stays. No registration at all = [] (the stock dialog).
export function readSettingsPages(
  builtInKeys = [],
  source = window.extensions?.settings_pages,
) {
  if (!Array.isArray(source)) return []
  const taken = new Set(builtInKeys)
  const pages = []
  for (const raw of source) {
    const { page, error } = normalizeSettingsPage(raw)
    if (error) {
      console.warn(`CRM settings page ignored: ${error}`)
      continue
    }
    if (taken.has(page.key)) {
      console.warn(
        `CRM settings page ignored: key "${page.key}" is already used`,
      )
      continue
    }
    taken.add(page.key)
    pages.push(page)
  }
  return pages
}
