import AppsIcon from '@/components/Icons/AppsIcon.vue'
import { showSettings, activeSettingsPage } from '@/composables/settings'
import { showAboutModal } from '@/composables/modals'
import { useHelpUrl } from '@/composables/useHelpUrl'
import LucideLayoutGrid from '~icons/lucide/layout-grid'
import { spriteIcon } from '@/utils/spriteIcon'
import { buildApps } from '@/utils/appsList'
import { sanitizeHTML } from '@/utils'
import { createResource } from 'frappe-ui'
import { computed, h, markRaw } from 'vue'

/**
 * The menu under the app logo, built from FCRM Settings' `dropdown_items` rows.
 * `getItems` returns the rows, so the sidebar and the App menu settings preview
 * build the same menu from saved and unsaved rows.
 */
export function useAppMenu(getItems) {
  const { hasHelp, openHelp } = useHelpUrl()

  const apps = createResource({
    url: 'frappe.apps.get_apps',
    cache: 'apps',
    auto: true,
    // canonical titles/logos and the Rendszer entry (/desk) come from the API;
    // buildApps orders them and fills the gaps when platform_customize is absent
    transform: (data) => buildApps(data, __('System'), __),
  })

  const groups = computed(() => {
    // no hosting account entry here (older sites still have the row until the
    // next migrate removes it)
    const items = (getItems() || []).filter(
      (item) => !item.hidden && item.name1 !== 'login_to_fc',
    )
    const _groups = [{ group: '', hideLabel: true, options: [] }]
    for (const item of items) {
      if (item.parent_submenu) continue
      if (item.type === 'Separator') {
        _groups.push({ group: '', hideLabel: true, options: [] })
        continue
      }
      const links = holdsLinks(item)
        ? items.filter((link) => link.parent_submenu === item.name1)
        : []
      const option = menuOption(item, links.map(childOption).filter(Boolean))
      if (option) _groups.at(-1).options.push(option)
    }
    // A separator with nothing after it must not draw a trailing divider.
    return _groups.filter((group) => group.options.length)
  })

  /** `links` are the options of the links shown inside this item. */
  function menuOption(item, links) {
    const icon = menuItemIcon(item)
    if (item.is_standard) return standardOption(item, icon, links)
    if (item.type !== 'Submenu') return linkOption(item)
    // An empty submenu stays out of the menu.
    return links.length ? { icon, label: __(item.label), submenu: links } : null
  }

  function childOption(item) {
    if (!item.is_standard) return linkOption(item)
    return standardOption(item, menuItemIcon(item), [])
  }

  function linkOption(item) {
    return {
      icon: menuItemIcon(item),
      label: __(item.label),
      onClick: () => {
        const route = safeRoute(item.route)
        if (route) window.open(route, item.open_in_new_window ? '_blank' : '')
      },
    }
  }

  function standardOption(item, icon, links) {
    const label = __(item.label)
    switch (item.name1) {
      case 'app_selector':
        return { icon, label, submenu: appSubmenu() }
      case 'settings':
        // the Settings pages are usable on a phone too
        return { icon, label, onClick: openGeneralSettings }
      case 'help': {
        // "Documentation" is not a saved row: it shows only with a configured
        // help URL (composables/useHelpUrl.js) and opens that URL
        const submenu = [...documentationOptions(), ...links]
        return submenu.length ? { icon, label, submenu } : null
      }
      case 'about':
        return { icon, label, onClick: () => (showAboutModal.value = true) }
    }
  }

  function documentationOptions() {
    if (!hasHelp.value) return []
    return [
      {
        icon: spriteIcon('book-open'),
        label: __('Documentation'),
        onClick: () => openHelp(),
      },
    ]
  }

  function appSubmenu() {
    return (apps.data || buildApps([], __('System'), __)).map((app) => ({
      label: app.title,
      onClick: () => (window.location.href = app.route),
      slots: {
        prefix: () =>
          app.logo
            ? h('img', { class: 'size-5 rounded-4', src: app.logo })
            : h(LucideLayoutGrid, { class: 'size-5 p-0.5 text-ink-gray-7' }),
      },
    }))
  }

  return { groups }
}

/** Whether the row opens a submenu that can hold links: a Submenu row, or the built-in Help. */
export function holdsLinks(item) {
  return item.type === 'Submenu' || (item.is_standard && item.name1 === 'help')
}

/** The icon a menu row shows: a built-in's own, a lucide name, or a saved SVG. */
export function menuItemIcon(item) {
  if (item.is_standard && item.name1 === 'app_selector')
    return markRaw(AppsIcon)
  const icon =
    item.icon || (item.type === 'Submenu' ? 'folder' : 'external-link')
  if (icon.startsWith('<svg')) {
    return markRaw(h('div', { innerHTML: sanitizeHTML(icon) }))
  }
  return spriteIcon(icon)
}

/** The link as an absolute http(s) URL, or '' for anything else, such as `javascript:`. */
export function safeRoute(route) {
  if (typeof route !== 'string' || !route) return ''
  try {
    const url = new URL(route, window.location.origin)
    return ['http:', 'https:'].includes(url.protocol) ? url.href : ''
  } catch {
    return ''
  }
}

function openGeneralSettings() {
  activeSettingsPage.value = 'General'
  showSettings.value = true
}
