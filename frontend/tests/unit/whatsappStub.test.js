import { readdirSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'

// The whatsapp app is optional and not installed here: the build must not download its UI,
// it uses the stand-in of whatsapp-stub/ unless the app lies beside CRM.
const root = resolve(import.meta.dirname, '../..')

function sources(dir) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const path = join(dir, entry.name)
    if (entry.isDirectory()) return sources(path)
    return /\.(vue|js|ts)$/.test(entry.name) ? [path] : []
  })
}

function importedNames() {
  const names = new Set()
  for (const file of sources(join(root, 'src'))) {
    const code = readFileSync(file, 'utf8')
    for (const match of code.matchAll(
      /import\s*\{([^}]*)\}\s*from\s*'@whatsapp\/ui'/g,
    )) {
      for (const part of match[1].split(',')) {
        const name = part.trim().split(/\s+as\s+/)[0]
        if (name) names.add(name)
      }
    }
  }
  return [...names].sort()
}

describe('whatsapp UI without the whatsapp app', () => {
  it('the build downloads nothing', () => {
    const config = readFileSync(join(root, 'whatsapp-ui.js'), 'utf8')
    expect(config).not.toContain('child_process')
    expect(config).not.toContain('https://')
  })

  it('the stand-in has every name the CRM imports, and reports no messages', async () => {
    const stub = await import('../../whatsapp-stub/ui/src/index.js')
    expect(importedNames().length).toBeGreaterThan(0)
    for (const name of importedNames()) expect(stub[name], name).toBeDefined()
    expect(stub.useMessages().messages).toEqual([])
    expect(stub.useTemplates().templates).toEqual([])
  })
})
