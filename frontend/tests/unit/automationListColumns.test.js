import { describe, expect, it } from 'vitest'
import { automationListColumns } from '@/utils/automationListColumns.js'
import page from '@/components/Settings/WorkflowAutomations/WorkflowAutomationPage.vue?raw'

describe('automationListColumns', () => {
  it('keeps the five desktop columns', () => {
    expect(automationListColumns(false)).toHaveLength(5)
  })

  it('on a phone has no fixed minimum: the name column takes the free width', () => {
    const columns = automationListColumns(true)
    expect(columns).toEqual(['minmax(0, 1fr)', 'auto', 'auto'])
    expect(columns.join(' ')).not.toMatch(/\d+px/)
  })

  it('renders as many header cells as columns, on a phone and on a desktop', () => {
    // header cells: Name (always), Document Type + Status (not on a phone), Enabled, Created By
    const header = page.slice(
      page.indexOf('<ListHeader'),
      page.indexOf('</ListHeader>'),
    )
    const always = (header.match(/<ListHeaderCell>/g) || []).length
    const desktopOnly = (
      header.match(/<ListHeaderCell v-if="!isPhone">/g) || []
    ).length
    expect(always).toBe(automationListColumns(true).length)
    expect(always + desktopOnly).toBe(automationListColumns(false).length)
  })
})
