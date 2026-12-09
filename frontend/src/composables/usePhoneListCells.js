import { phoneCardRoles } from '@/utils/listColumns'

/**
 * Marks each cell of a list row with its part of the phone card (see `phoneCardRoles`). Below the md
 * breakpoint `.crm-phone-cards` (index.css) lays the row out from these marks; from md up they do
 * nothing. Use: `<ListRowItem v-bind="phoneCell(column, row)" />` inside the ListRows slot.
 */
export function usePhoneListCells(getColumns) {
  function phoneCell(column, row) {
    return { 'data-phone-cell': phoneCardRoles(getColumns(), row)[column.key] }
  }
  return { phoneCell }
}
