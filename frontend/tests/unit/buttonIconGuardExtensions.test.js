import { describe, expect, it } from 'vitest'
import { existsSync } from 'node:fs'
import { join } from 'node:path'
import { scanRoot } from '../helpers/buttonIconScan.js'

// Same rule-14 scan as buttonIconGuard.test.js, over the pages that the extension package
// platform_customize/frontend mounts into the CRM (checks, statuses, media, drafts ...).
// Those pages must also use the host's components, so they get the same guards. The test skips
// when that package does not sit next to this app (a standalone CRM checkout). No allowlist.

const PLATFORM_CUSTOMIZE_SRC = join(
  import.meta.dirname,
  '../../../../platform_customize/frontend/src',
)

describe('extension package buttons have icons (rule 14)', () => {
  it('has no icon-less captioned Button in platform_customize/frontend', () => {
    if (!existsSync(PLATFORM_CUSTOMIZE_SRC)) return
    expect(scanRoot(PLATFORM_CUSTOMIZE_SRC)).toEqual([])
  })
})
