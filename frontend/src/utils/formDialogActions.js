import { resolveButtonIcon } from '@/utils/buttonIcons'
import { resolveDisabled } from '@/utils/formDialogHooks'

// The button row of formDialog (see .pi/feats/form-scripting/ui-actions-contract.md).
// Pure functions: the dialog component only renders what they return.

export const ACTION_ALIGNS = ['left', 'right']
export const ACTIONS_LAYOUTS = ['row', 'column']

/**
 * One action as the dialog renders it. Every key besides `label` is optional.
 * The icon is never empty: the author's, else the table icon of the label, else a fallback.
 * `disabled` may be a function of the current dialog `data`.
 */
export function normalizeDialogAction(action, index, data = {}) {
  const source = action && typeof action === 'object' ? action : {}
  const label = typeof source.label === 'string' ? source.label : ''
  const iconOnly = Boolean(source.iconOnly)
  return {
    index,
    label,
    variant: source.variant,
    theme: source.theme,
    icon: resolveButtonIcon(source.icon, label),
    iconRight: source.iconRight || undefined,
    // an icon-only button has no text, so the label is its tooltip and its accessible name
    tooltip: source.tooltip || (iconOnly ? label : undefined),
    iconOnly,
    align: ACTION_ALIGNS.includes(source.align) ? source.align : 'right',
    disabled: resolveDisabled(source.disabled, data),
  }
}

/**
 * Splits normalized actions into the left group (danger / secondary) and the right group.
 * `row` (default): left group at the left edge, right group at the right edge, the solid
 * (main) action last of its group, so a script that lists the main action first still gets
 * it at the far right. `column`: the old stack, one full-width button per line, in order.
 */
export function layoutDialogActions(actions, layout = 'row') {
  const items = actions.filter(Boolean)
  if (layout === 'column') return { layout: 'column', left: [], right: items }
  const mainLast = (group) => [
    ...group.filter((a) => a.variant !== 'solid'),
    ...group.filter((a) => a.variant === 'solid'),
  ]
  return {
    layout: 'row',
    left: mainLast(items.filter((a) => a.align === 'left')),
    right: mainLast(items.filter((a) => a.align !== 'left')),
  }
}

/** The layout name of the dialog option `actionsLayout`; anything unknown means `row`. */
export function resolveActionsLayout(value) {
  return ACTIONS_LAYOUTS.includes(value) ? value : 'row'
}
