import { describe, expect, it } from 'vitest'

import appMenuSettings from '@/components/Settings/AppMenu/AppMenuSettings.vue?raw'
import appMenuPreview from '@/components/Settings/AppMenu/AppMenuPreview.vue?raw'
import emailArea from '@/components/Activities/EmailArea.vue?raw'
import notificationFilters from '@/components/NotificationFilters.vue?raw'
import dealContactDetails from '@/components/DealContactDetails.vue?raw'

// Layout rules of the upstream screens taken over with 16.10.0, found in the browser
// on a phone (390 px) and in the 352 px notification panel.
describe('App menu settings on a phone', () => {
  it('stacks the list above the preview instead of scrolling sideways', () => {
    expect(appMenuSettings).toContain('p-4 md:p-8')
    expect(appMenuSettings).toContain('flex-col gap-6 md:flex-row')
    expect(appMenuPreview).toContain('w-full md:w-64')
    // the three "add" buttons wrap instead of pushing the page wider
    expect(appMenuSettings).toContain('<div class="flex shrink-0 flex-wrap gap-2">')
  })
})

describe('e-mail header on a phone', () => {
  it('lets the date and actions wrap, so the sender name stays readable', () => {
    expect(emailArea).toContain(
      'flex flex-wrap items-center justify-between gap-x-2 text-ink-gray-9',
    )
    expect(emailArea).toContain('flex min-w-0 flex-1 basis-40 items-center')
  })
})

describe('notification filters', () => {
  it('wrap inside the panel with longer (translated) labels', () => {
    expect(notificationFilters).toContain('flex flex-wrap items-center')
  })
})

describe('deal contact rows', () => {
  it('show the label under the address, not beside it', () => {
    expect(dealContactDetails).toMatch(
      /<div class="min-w-0 flex-1">[\s\S]*<ContactLabel[\s\S]*:editable="false"[\s\S]*<\/div>\s*<\/div>/,
    )
  })
})
