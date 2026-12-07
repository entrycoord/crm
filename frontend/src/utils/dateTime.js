// The one place that turns Frappe's System Settings date/time formats into
// dayjs formats. Date and time shown in the CRM follow System Settings
// (date_format, time_format; the time zone is applied by dayjsLocal through the
// systemTimezone / localTimezone config set in App.vue). Frappe offers only 24 h
// time formats, so no hour-12 token (h, hh, a, A) belongs anywhere in the CRM.
import { dayjs, dayjsLocal } from 'frappe-ui'

// Frappe date_format option -> dayjs format
const DATE_FORMATS = {
  'yyyy-mm-dd': 'YYYY-MM-DD',
  'dd-mm-yyyy': 'DD-MM-YYYY',
  'dd/mm/yyyy': 'DD/MM/YYYY',
  'dd.mm.yyyy': 'DD.MM.YYYY',
  'mm/dd/yyyy': 'MM/DD/YYYY',
  'mm-dd-yyyy': 'MM-DD-YYYY',
}
const TIME_FORMATS = ['HH:mm:ss', 'HH:mm']

export const FALLBACK_DATE_FORMAT = 'YYYY-MM-DD'
export const FALLBACK_TIME_FORMAT = 'HH:mm'

function sysdefaults() {
  return (typeof window !== 'undefined' && window.sysdefaults) || {}
}

// 'dd.mm.yyyy' -> 'DD.MM.YYYY'; unknown or missing -> ISO order
export function userDateFormat() {
  const raw = String(sysdefaults().date_format || '')
    .trim()
    .toLowerCase()
  return DATE_FORMATS[raw] || FALLBACK_DATE_FORMAT
}

// 'HH:mm:ss' or 'HH:mm'; `seconds: false` always gives 'HH:mm'
export function userTimeFormat({ seconds = true } = {}) {
  const raw = String(sysdefaults().time_format || '').trim()
  const format = TIME_FORMATS.includes(raw) ? raw : FALLBACK_TIME_FORMAT
  return seconds ? format : 'HH:mm'
}

export function userDateTimeFormat({ weekday = false, seconds = true } = {}) {
  const date = userDateFormat()
  const time = userTimeFormat({ seconds })
  return `${weekday ? 'ddd, ' : ''}${date} ${time}`
}

function toDayjs(value) {
  if (!value) return null
  const parsed = dayjs.isDayjs(value) ? value : dayjsLocal(value)
  return parsed?.isValid?.() ? parsed : null
}

function formatWith(value, format) {
  try {
    const parsed = toDayjs(value)
    return parsed ? parsed.format(format) : ''
  } catch {
    return ''
  }
}

// Strings and Dates are server values (system time zone, shown in the user's
// time zone); a dayjs object is used as is.
export function formatUserDate(value, { weekday = false } = {}) {
  return formatWith(value, `${weekday ? 'ddd, ' : ''}${userDateFormat()}`)
}

export function formatUserTime(value, { seconds = true } = {}) {
  return formatWith(value, userTimeFormat({ seconds }))
}

export function formatUserDateTime(value, options = {}) {
  return formatWith(value, userDateTimeFormat(options))
}

// A bare clock value from the server ("08:30:00", a Time field) has no date or
// time zone: format it as text in the System Settings time format.
export function formatClockTime(value, { seconds = true } = {}) {
  const match = /^(\d{1,2}):(\d{1,2})(?::(\d{1,2}))?/.exec(
    String(value ?? '').trim(),
  )
  if (!match) return ''
  const pad = (n) => String(parseInt(n, 10) || 0).padStart(2, '0')
  const clock = `${pad(match[1])}:${pad(match[2])}`
  return seconds && userTimeFormat() === 'HH:mm:ss'
    ? `${clock}:${pad(match[3])}`
    : clock
}
