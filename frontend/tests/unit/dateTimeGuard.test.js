import { describe, expect, it } from 'vitest'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import { join } from 'node:path'

// Frappe has no 12 hour time format. Every date and time shown in the CRM goes
// through utils/dateTime.js (System Settings); this test keeps hard-coded
// formats out of the source.

const SRC = join(import.meta.dirname, '../../src')
const IGNORED = [join('src', 'utils', 'dateTime.js')]

function sourceFiles(dir) {
  return readdirSync(dir).flatMap((name) => {
    const path = join(dir, name)
    if (statSync(path).isDirectory()) return sourceFiles(path)
    return /\.(vue|js|ts)$/.test(name) ? [path] : []
  })
}

const files = sourceFiles(SRC).filter(
  (file) => !IGNORED.some((ignored) => file.endsWith(ignored)),
)

// 'h:mm', 'hh:mm' (12 hour clock tokens) or a trailing am/pm token after the minutes
const HOUR12_FORMAT = /\bh{1,2}:mm|\bmm(?::ss)?\s*[aA](?=['"`])/
const HOUR12_OPTION = /hour12\s*:\s*true/
// literal month / weekday formats in front of a formatDate / dayjs call
const LITERAL_DISPLAY_FORMAT =
  /(?:formatDate|\.format)\([^)\n]*['"`][^'"`\n]*(?:MMM|ddd)[^'"`\n]*['"`]/

describe('no hard-coded 12 hour or English-ordered date formats in the CRM source', () => {
  it('scans the source tree', () => {
    expect(files.length).toBeGreaterThan(100)
  })

  it('has no h / hh / a / A time tokens in format strings', () => {
    const offenders = files.filter((file) => {
      const text = readFileSync(file, 'utf8')
      return text
        .split('\n')
        .some(
          (line) =>
            !/__\(/.test(line) &&
            (HOUR12_FORMAT.test(line) || HOUR12_OPTION.test(line)),
        )
    })
    expect(offenders).toEqual([])
  })

  it('has no literal MMM / ddd display format passed to formatDate or format()', () => {
    const offenders = files.filter((file) =>
      LITERAL_DISPLAY_FORMAT.test(readFileSync(file, 'utf8')),
    )
    expect(offenders).toEqual([])
  })

  it('the guard itself catches the old formats', () => {
    for (const bad of [
      "formatDate(x, 'D MMM, hh:mm a')",
      "time.format('h:mm A')",
      "'ddd, MMM D, YYYY h:mm a'",
      'hour12: true',
    ]) {
      expect(
        HOUR12_FORMAT.test(bad) ||
          HOUR12_OPTION.test(bad) ||
          LITERAL_DISPLAY_FORMAT.test(bad),
      ).toBe(true)
    }
    for (const good of [
      'formatUserDateTime(x, { seconds: false })',
      "formatDate(new Date(), 'YYYY_MM_DD_HH_mm_ss')",
      "dayjs(x).format('YYYY-MM-DD HH:mm:ss')",
    ]) {
      expect(
        HOUR12_FORMAT.test(good) ||
          HOUR12_OPTION.test(good) ||
          LITERAL_DISPLAY_FORMAT.test(good),
      ).toBe(false)
    }
  })
})
