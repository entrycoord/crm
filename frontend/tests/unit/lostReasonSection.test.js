import { describe, expect, it } from 'vitest'
import {
  LOST_REASON_SECTION,
  visibleSidePanelSections,
} from '@/utils/lostReasonSection.js'

const sections = [
  { name: 'contacts_section', label: 'Contacts' },
  { name: LOST_REASON_SECTION, label: 'Lost Reason' },
  { name: 'details_section', label: 'Details' },
]
const names = (list) => list.map((section) => section.name)

describe('the Lost Reason section of the side panel', () => {
  it('shows on a Lost record, where the layout puts it', () => {
    expect(names(visibleSidePanelSections(sections, true))).toEqual([
      'contacts_section',
      LOST_REASON_SECTION,
      'details_section',
    ])
  })

  it('is dropped on any other record, the other sections stay in order', () => {
    expect(names(visibleSidePanelSections(sections, false))).toEqual([
      'contacts_section',
      'details_section',
    ])
  })

  it('does not change the layout it was given', () => {
    visibleSidePanelSections(sections, false)
    expect(sections).toHaveLength(3)
  })

  it('leaves a layout that has no such section as it is', () => {
    const plain = [{ name: 'details_section' }]
    expect(names(visibleSidePanelSections(plain, false))).toEqual(['details_section'])
  })

  it('passes through a layout that has not loaded yet', () => {
    expect(visibleSidePanelSections(undefined, false)).toBeUndefined()
    expect(visibleSidePanelSections(null, false)).toBeNull()
  })

  it('follows the status type live: Lost shows, an open status hides', () => {
    expect(names(visibleSidePanelSections(sections, false))).not.toContain(LOST_REASON_SECTION)
    expect(names(visibleSidePanelSections(sections, true))).toContain(LOST_REASON_SECTION)
  })
})
