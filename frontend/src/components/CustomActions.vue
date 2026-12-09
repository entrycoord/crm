<template>
  <template v-if="plan.buttons.length && !isMobileView">
    <Button
      v-for="entry in plan.buttons"
      :key="entry.label + entry.icon"
      :icon="
        entry.iconOnly && !entry.badge ? spriteIcon(entry.icon) : undefined
      "
      :iconLeft="
        entry.iconOnly && !entry.badge ? undefined : spriteIcon(entry.icon)
      "
      :tooltip="entry.tooltip"
      :theme="entry.theme"
      :variant="entry.variant"
      :aria-label="entry.iconOnly ? entry.label : undefined"
      @click="entry.action.onClick(close)"
    >
      <!-- the text is a slot (not `label`): the Button would take `label` as the aria-label, but an icon-only button
           with a compact state (badge) needs the full label as its accessible name -->
      {{ entry.iconOnly ? entry.badge : entry.label }}
    </Button>
  </template>
  <Dropdown v-if="groupedActions.length" :options="groupedActions" align="end">
    <Button
      icon="lucide-more-horizontal"
      :tooltip="__('More actions')"
      :aria-label="__('More actions')"
    />
  </Dropdown>
  <template v-if="groupedWithLabelActions.length && !isMobileView">
    <div v-for="g in groupedWithLabelActions" :key="g.label">
      <Dropdown v-slot="{ open }" :options="g.action">
        <Button
          :label="g.button.iconOnly ? undefined : g.label"
          :iconLeft="spriteIcon(g.button.icon)"
          :iconRight="open ? 'lucide-chevron-up' : 'lucide-chevron-down'"
          :tooltip="g.button.tooltip"
          :aria-label="g.button.iconOnly ? g.label : undefined"
        />
      </Dropdown>
    </div>
  </template>
</template>

<script setup>
import { computed } from 'vue'
import { Dropdown } from 'frappe-ui'
import { isMobileView } from '@/composables/settings'
import { isWideHeader } from '@/composables/useWideHeader'
import { planGroupButton, planHeaderActions } from '@/utils/customActions'
import { spriteIcon } from '@/utils/spriteIcon'

const props = defineProps({
  actions: { type: [Object, Array, undefined], default: () => [] },
  close: { type: Function, default: () => {} },
})

const normalActions = computed(() => {
  return props.actions.filter((action) => !action.group)
})

const plan = computed(() =>
  planHeaderActions(normalActions.value, {
    wide: isWideHeader.value,
    mobile: isMobileView.value,
  }),
)

// the menu entries of a group action; a copy, so a recompute never wraps the script's own callbacks twice
function withMenuOptions(action) {
  return {
    ...action,
    options: (action.options || action.items).map((item) => ({
      ...item,
      icon: spriteIcon(item.icon),
      onClick: () => item.onClick(props.close),
    })),
  }
}

const groupedWithLabelActions = computed(() => {
  let _actions = []

  props.actions
    .filter((action) => action.buttonLabel && action.group)
    .forEach((source) => {
      const action = withMenuOptions(source)
      let groupIndex = _actions.findIndex((a) => a.label === action.buttonLabel)

      if (groupIndex > -1) {
        _actions[groupIndex].action.push(action)
      } else {
        _actions.push({
          label: action.buttonLabel,
          button: planGroupButton(action, { wide: isWideHeader.value }),
          action: [action],
        })
      }
    })
  return _actions
})

const groupedActions = computed(() => {
  let _actions = []
  // mobile (every action) and the narrow header (the `secondary` ones) list the buttons in this menu
  if (plan.value.menu.length) {
    _actions.push({
      group: __('Actions'),
      hideLabel: true,
      options: plan.value.menu.map((entry) => ({
        label: entry.label,
        onClick: () => entry.action.onClick(props.close),
        icon: spriteIcon(entry.icon),
        // the menu knows gray and red only
        theme: entry.theme === 'red' ? 'red' : undefined,
      })),
    })
  }
  if (isMobileView.value && groupedWithLabelActions.value.length) {
    groupedWithLabelActions.value.map((group) => {
      group.action.forEach((action) => _actions.push(action))
    })
  }

  props.actions
    .filter((action) => action.group && !action.buttonLabel)
    .forEach((action) => _actions.push(withMenuOptions(action)))

  return _actions
})
</script>
