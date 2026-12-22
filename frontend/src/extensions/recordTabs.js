import { normalizeBundleUrl } from './bundleLoader'
import {
  DEFAULT_RECORD_TAB_DOCTYPES,
  DEFAULT_RECORD_TAB_ICON,
  RECORD_TAB_DOCTYPES,
} from './hostApi'

const KEY = /^[A-Za-z0-9][A-Za-z0-9_-]{0,63}$/
const ICON = /^[a-z0-9][a-z0-9-]{0,63}$/

// One descriptor of `window.extensions.record_tabs` (the server already checked it; this is
// the second check in the browser) -> normalised tab or { error }.
export function normalizeRecordTab(raw) {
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
      : DEFAULT_RECORD_TAB_ICON
  const doctypes = Array.isArray(raw.doctypes)
    ? raw.doctypes.filter((doctype) => RECORD_TAB_DOCTYPES.includes(doctype))
    : [...DEFAULT_RECORD_TAB_DOCTYPES]
  return {
    tab: {
      key: raw.key,
      label,
      icon,
      doctypes,
      after: typeof raw.after === 'string' ? raw.after : '',
      bundleUrl,
      cssUrl: normalizeBundleUrl(raw.css_url) || '',
      contract,
    },
  }
}

// The record tabs other apps registered. A broken descriptor, a duplicate key or a key that a
// built-in tab already uses is skipped with a console warning; everything else stays. No
// registration at all = [] (the stock record pages).
export function readRecordTabs(
  builtInValues = [],
  source = window.extensions?.record_tabs,
) {
  if (!Array.isArray(source)) return []
  const taken = new Set(builtInValues)
  const tabs = []
  for (const raw of source) {
    const { tab, error } = normalizeRecordTab(raw)
    if (error) {
      console.warn(`CRM record tab ignored: ${error}`)
      continue
    }
    if (taken.has(tab.key)) {
      console.warn(`CRM record tab ignored: key "${tab.key}" is already used`)
      continue
    }
    taken.add(tab.key)
    tabs.push(tab)
  }
  return tabs
}

// The tabs of one record page with the extension tabs of its doctype added: after the tab named
// in `after` (a tab `value`), else at the end. Pure; `label` translates, `icon` turns the name
// of a lucide icon into what the Tabs component shows.
export function addRecordTabs(tabs, extensionTabs, doctype, { label, icon }) {
  const result = [...tabs]
  for (const tab of extensionTabs) {
    if (!tab.doctypes.includes(doctype)) continue
    const entry = {
      // `name` is what the Activities code switches on: never the text, so a tab called "Emails" cannot be taken for the built-in one
      name: `extension:${tab.key}`,
      value: tab.key,
      label: label(tab.label),
      iconLeft: icon(tab.icon),
      extension: tab,
    }
    const at = tab.after ? result.findIndex((t) => t.value === tab.after) : -1
    result.splice(at === -1 ? result.length : at + 1, 0, entry)
  }
  return result
}
