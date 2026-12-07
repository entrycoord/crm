import { resolveButtonIcon } from '@/utils/buttonIcons'

// Header buttons that Form Scripts add (CustomActions.vue); contract: .pi/feats/form-scripting/ui-actions-contract.md.
// Pure functions: the component only renders what they return.

/** From this window width on, header buttons show icon and label; below it icon and tooltip. */
export const WIDE_HEADER_MIN_WIDTH = 1600

/** Icon of the dropdown button of a button group when the script gives no `buttonIcon`. */
export const GROUP_BUTTON_FALLBACK_ICON = 'lucide-list'

/** Themes and variants of a header button (the frappe-ui Button's); anything else leaves the default look. */
export const HEADER_ACTION_THEMES = ['gray', 'blue', 'green', 'red']
export const HEADER_ACTION_VARIANTS = ['subtle', 'solid', 'outline', 'ghost']

function oneOf(value, allowed) {
  return allowed.includes(value) ? value : undefined
}

function actionLabel(action) {
  return typeof action?.label === 'string' ? action.label : ''
}

/**
 * Splits the plain (non-group) header actions into the buttons shown in the header and the
 * entries of the "..." menu. Every entry has an icon (the script's, the table's, a fallback).
 *   wide:   all actions are buttons with icon and label.
 *   narrow: buttons with icon and tooltip only; actions with `secondary: true` move to the menu.
 *   mobile: every action is a menu entry (as before).
 * `theme` ('gray' | 'blue' | 'green' | 'red') and `variant` ('subtle' | 'solid' | 'outline' | 'ghost')
 * colour the button (a warning badge is `theme: 'red'`); an unknown value is dropped, not an error.
 */
export function planHeaderActions(actions, { wide, mobile = false }) {
  const buttons = []
  const menu = []
  for (const action of (actions || []).filter(Boolean)) {
    const label = actionLabel(action)
    const entry = {
      action,
      label,
      icon: resolveButtonIcon(action.icon, label),
      tooltip: action.tooltip || label || undefined,
      theme: oneOf(action.theme, HEADER_ACTION_THEMES),
      variant: oneOf(action.variant, HEADER_ACTION_VARIANTS),
    }
    if (mobile || (!wide && action.secondary)) menu.push(entry)
    else buttons.push({ ...entry, iconOnly: !wide })
  }
  return { buttons, menu }
}

/** Icon, tooltip and icon-only flag of the dropdown button of a button group. */
export function planGroupButton(action, { wide }) {
  const label =
    typeof action?.buttonLabel === 'string' ? action.buttonLabel : ''
  return {
    label,
    icon: resolveButtonIcon(
      action?.buttonIcon,
      label,
      GROUP_BUTTON_FALLBACK_ICON,
    ),
    tooltip: action?.tooltip || label || undefined,
    iconOnly: !wide,
  }
}
