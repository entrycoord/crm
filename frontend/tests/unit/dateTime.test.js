import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { dayjs, setConfig } from 'frappe-ui'
import {
  formatClockTime,
  formatUserDate,
  formatUserDateTime,
  formatUserTime,
  userDateFormat,
  userDateTimeFormat,
  userTimeFormat,
} from '../../src/utils/dateTime.js'
import { formatDate, getFormat } from '../../src/utils/index.js'

// 2026-12-07 (Monday) 13:05:09 in the system time zone
const STAMP = '2026-12-07 13:05:09'
const original = window.sysdefaults

function setDefaults(date_format, time_format) {
  window.sysdefaults = { currency: 'USD', date_format, time_format }
}

beforeEach(() => {
  setConfig('systemTimezone', null)
  setConfig('localTimezone', null)
  dayjs.locale('en')
})
afterEach(() => {
  window.sysdefaults = original
})

describe('user date and time format follow System Settings', () => {
  const dates = {
    'yyyy-mm-dd': '2026-12-07',
    'dd-mm-yyyy': '07-12-2026',
    'dd/mm/yyyy': '07/12/2026',
    'dd.mm.yyyy': '07.12.2026',
    'mm/dd/yyyy': '12/07/2026',
    'mm-dd-yyyy': '12-07-2026',
  }
  const times = { 'HH:mm:ss': '13:05:09', 'HH:mm': '13:05' }

  for (const [dateFormat, dateText] of Object.entries(dates)) {
    for (const [timeFormat, timeText] of Object.entries(times)) {
      it(`${dateFormat} + ${timeFormat}`, () => {
        setDefaults(dateFormat, timeFormat)
        expect(formatUserDate(STAMP)).toBe(dateText)
        expect(formatUserTime(STAMP)).toBe(timeText)
        expect(formatUserDateTime(STAMP)).toBe(`${dateText} ${timeText}`)
        expect(formatDate(STAMP, '', true, true)).toBe(
          `${dateText} ${timeText}`,
        )
      })
    }
  }

  it('can drop seconds and add the weekday', () => {
    setDefaults('dd.mm.yyyy', 'HH:mm:ss')
    expect(formatUserDateTime(STAMP, { seconds: false })).toBe(
      '07.12.2026 13:05',
    )
    expect(formatUserDateTime(STAMP, { weekday: true })).toBe(
      'Mon, 07.12.2026 13:05:09',
    )
    expect(formatUserDate(STAMP, { weekday: true })).toBe('Mon, 07.12.2026')
  })

  it('never produces a 12 hour clock or am/pm marker', () => {
    setDefaults('yyyy-mm-dd', 'HH:mm:ss')
    const pm = '2026-12-07 19:26:00'
    expect(formatUserTime(pm)).toBe('19:26:00')
    expect(formatUserDateTime(pm, { weekday: true })).not.toMatch(
      /\b[ap]m\b|\b[de][ue]\b/i,
    )
    expect(formatDate(pm)).toBe('Mon, 2026-12-07 19:26:00')
  })

  it('uses Hungarian weekday names in the Hungarian locale', async () => {
    await import('dayjs/esm/locale/hu.js')
    dayjs.locale('hu')
    setDefaults('yyyy-mm-dd', 'HH:mm')
    expect(formatUserDate(STAMP, { weekday: true })).toBe('hét, 2026-12-07')
  })

  it('accepts a dayjs value as is', () => {
    setDefaults('yyyy-mm-dd', 'HH:mm')
    expect(formatUserTime(dayjs(STAMP), { seconds: false })).toBe('13:05')
  })
})

describe('fallbacks never throw or return an empty format', () => {
  it('missing sysdefaults', () => {
    window.sysdefaults = undefined
    expect(userDateFormat()).toBe('YYYY-MM-DD')
    expect(userTimeFormat()).toBe('HH:mm')
    expect(userDateTimeFormat()).toBe('YYYY-MM-DD HH:mm')
    expect(formatUserDateTime(STAMP)).toBe('2026-12-07 13:05')
    expect(getFormat('', '', true, false, false)).toBe('YYYY-MM-DD')
  })

  it('empty or invalid values', () => {
    setDefaults('', '')
    expect(userDateTimeFormat()).toBe('YYYY-MM-DD HH:mm')
    setDefaults('banana', 'h:mm a')
    expect(userDateFormat()).toBe('YYYY-MM-DD')
    expect(userTimeFormat()).toBe('HH:mm')
  })

  it('invalid or empty date gives an empty string', () => {
    setDefaults('yyyy-mm-dd', 'HH:mm:ss')
    expect(formatUserDate('')).toBe('')
    expect(formatUserDateTime(null)).toBe('')
    expect(formatUserTime('not a date')).toBe('')
  })
})

describe('time zone: server time in the system zone, shown in the user zone', () => {
  it('converts from the system time zone to the user time zone', () => {
    setDefaults('yyyy-mm-dd', 'HH:mm')
    setConfig('systemTimezone', 'Asia/Kolkata')
    setConfig('localTimezone', 'Europe/Budapest')
    // 13:05 India time (UTC+5:30) is 07:35 UTC = 08:35 in Budapest (UTC+1, December)
    expect(formatUserDateTime(STAMP, { seconds: false })).toBe(
      '2026-12-07 08:35',
    )
  })
})

describe('getFormat keeps its flag contract', () => {
  it('maps the flags to date, time and both', () => {
    setDefaults('dd.mm.yyyy', 'HH:mm')
    expect(getFormat('', '', true, false, false)).toBe('DD.MM.YYYY')
    expect(getFormat('', '', false, true, false)).toBe('HH:mm')
    expect(getFormat('', '', true, true, false)).toBe('DD.MM.YYYY HH:mm')
    expect(getFormat('', '', false, false, false)).toBe('ddd, DD.MM.YYYY HH:mm')
  })
})

describe('formatClockTime (bare Time field values)', () => {
  it('formats a server time as text, no time zone shift', () => {
    setDefaults('yyyy-mm-dd', 'HH:mm:ss')
    expect(formatClockTime('08:30:00')).toBe('08:30:00')
    expect(formatClockTime('8:5', { seconds: false })).toBe('08:05')
    setDefaults('yyyy-mm-dd', 'HH:mm')
    expect(formatClockTime('19:26:12')).toBe('19:26')
  })

  it('returns an empty string for empty or broken values', () => {
    expect(formatClockTime('')).toBe('')
    expect(formatClockTime(null)).toBe('')
    expect(formatClockTime('later')).toBe('')
  })
})
