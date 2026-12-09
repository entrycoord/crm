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

/** At most this many script actions stay in the header as buttons; the rest is in the "..." menu. */
export const MAX_VISIBLE_HEADER_ACTIONS = 3

/** `priority` of an action that sets none, and of one that is `secondary`: lower numbers are shown first. */
const DEFAULT_PRIORITY = 0
const SECONDARY_PRIORITY = 100

function priorityOf(action) {
  if (typeof action.priority === 'number' && !Number.isNaN(action.priority)) {
    return action.priority
  }
  return action.secondary ? SECONDARY_PRIORITY : DEFAULT_PRIORITY
}

/** Longest state text an icon-only button shows next to its icon. */
const MAX_BADGE_LENGTH = 8

/**
 * The compact state an icon-only button keeps visible (e.g. "0/1" of "Check (0/1) -> Move on"):
 * the action's own `badge`, else the first short parenthesised part of its label. Nothing when neither exists.
 */
export function actionBadge(action, label) {
  const own = action?.badge
  if (
    (typeof own === 'string' || typeof own === 'number') &&
    String(own) !== ''
  ) {
    return String(own).slice(0, MAX_BADGE_LENGTH)
  }
  const match = label.match(new RegExp(`\\(([^()]{1,${MAX_BADGE_LENGTH}})\\)`))
  return match ? match[1].trim() || undefined : undefined
}

/**
 * Splits the plain (non-group) header actions into the buttons shown in the header and the
 * entries of the "..." menu. Every entry has an icon (the script's, the table's, a fallback).
 *   desktop: the first MAX_VISIBLE_HEADER_ACTIONS actions by `priority` (lower first; `secondary: true` counts as 100;
 *            equal priority keeps the script's order) are buttons, wide = icon + label, narrower = icon + tooltip.
 *            The others are in the menu (label + icon), in the same order. A `secondary` action only stays a button
 *            while there are fewer than MAX_VISIBLE_HEADER_ACTIONS other actions.
 *   mobile:  every action is a menu entry.
 * An icon-only button keeps its compact state visible: `badge` (see actionBadge) is shown as text next to the icon.
 * `theme` ('gray' | 'blue' | 'green' | 'red') and `variant` ('subtle' | 'solid' | 'outline' | 'ghost')
 * colour the button (a warning badge is `theme: 'red'`); an unknown value is dropped, not an error.
 */
export function planHeaderActions(actions, { wide, mobile = false }) {
  const entries = (actions || []).filter(Boolean).map((action, order) => {
    const label = actionLabel(action)
    return {
      order,
      priority: priorityOf(action),
      action,
      label,
      icon: resolveButtonIcon(action.icon, label),
      tooltip: action.tooltip || label || undefined,
      badge: actionBadge(action, label),
      theme: oneOf(action.theme, HEADER_ACTION_THEMES),
      variant: oneOf(action.variant, HEADER_ACTION_VARIANTS),
    }
  })
  entries.sort((a, b) => a.priority - b.priority || a.order - b.order)
  const visibleCount = mobile ? 0 : MAX_VISIBLE_HEADER_ACTIONS
  // the sort keys are not part of the entry the component renders
  const strip = (entry) => {
    const rest = { ...entry }
    delete rest.order
    delete rest.priority
    return rest
  }
  return {
    buttons: entries.slice(0, visibleCount).map((entry) => ({
      ...strip(entry),
      iconOnly: !wide,
      // icon-only: the label is not visible any more, so the tooltip starts with it
      tooltip:
        !wide && entry.label && entry.tooltip && entry.tooltip !== entry.label
          ? `${entry.label}: ${entry.tooltip}`
          : entry.tooltip,
    })),
    menu: entries.slice(visibleCount).map(strip),
  }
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
