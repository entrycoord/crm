// Grid columns of the automation list in Settings. Wide screens show five columns; on a phone the
// minimums of those columns (104px + 104px + 80px) leave the Name and Document Type columns at 0px,
// so the phone list is name + document type stacked in one cell, then the switch, then the owner/menu.
const DESKTOP_COLUMNS = [
  'minmax(0, 4fr)',
  'minmax(0, 2fr)',
  'minmax(104px, 1.3fr)',
  'minmax(104px, 1fr)',
  'minmax(80px, 1.2fr)',
]
const PHONE_COLUMNS = ['minmax(0, 1fr)', 'auto', 'auto']

export function automationListColumns(isPhone) {
  return isPhone ? PHONE_COLUMNS : DESKTOP_COLUMNS
}
