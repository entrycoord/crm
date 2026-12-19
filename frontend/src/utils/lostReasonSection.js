// The Lost Reason section of the Lead and Deal side panel is a fixed part of the layout. The record page shows it on a Lost
// record only. "Lost" is the `type` of the status document, not its name (a site renames statuses and adds Lost-type ones), and
// a layout condition sees the record's fields only, so the page decides from the status store.
export const LOST_REASON_SECTION = 'lost_reason_section'

export function visibleSidePanelSections(sections, isLost) {
  if (!Array.isArray(sections) || isLost) return sections
  return sections.filter((section) => section.name !== LOST_REASON_SECTION)
}
