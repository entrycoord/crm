import { describe, expect, it } from 'vitest'
import fs from 'node:fs'
import path from 'node:path'

const settingsDir = path.resolve(
  import.meta.dirname,
  '../../src/components/Settings',
)

function vueFiles(dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name)
    if (entry.isDirectory()) return vueFiles(full)
    return entry.name.endsWith('.vue') ? [full] : []
  })
}

// V20 / R2: on a phone the title and the action buttons of a Settings page overlapped (a fixed `h-5` title
// over a two-line description) or cut each other (9/12 + 3/12 columns). One shared header wraps instead.
describe('Settings page header on a phone', () => {
  const header = fs.readFileSync(
    path.join(settingsDir, 'SettingsPageHeader.vue'),
    'utf8',
  )

  it('wraps the actions under the title and gives the title no fixed height', () => {
    expect(header).toContain('flex-wrap')
    expect(header).toContain('basis-40')
    expect(header).not.toMatch(/\bh-5\b/)
  })

  it('is used by every settings page instead of a hand-made 9/12 + 3/12 header', () => {
    const offenders = vueFiles(settingsDir)
      .filter((file) => {
        const source = fs.readFileSync(file, 'utf8')
        return (
          /\bw-9\/12\b/.test(source) ||
          /text-2xl-semibold leading-none h-5/.test(source)
        )
      })
      .map((file) => path.relative(settingsDir, file))
    expect(offenders).toEqual([])
  })
})
