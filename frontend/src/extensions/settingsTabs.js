// How extension pages join the Settings sidebar (pure, so it can be tested without the dialog).

// Adds each page to the group (`tab.id`) it asked for. A page of an unknown group
// cannot happen (the normaliser falls back to "customization"); a group that is
// missing in `tabs` simply drops the page.
export function addExtensionPages(tabs, pages, { component, label }) {
  pages.forEach((page) => {
    const tab = tabs.find((t) => t.id === page.group)
    tab?.items.push({
      key: page.key,
      label: label(page.label),
      icon: page.icon,
      component: component(page),
      extension: true,
    })
  })
  return tabs
}

// The tabs and items the current user may see. The server already filtered the
// extension pages by role, so they stay visible even in a group that is closed
// to non-managers; that group then holds nothing but those pages. A built-in page
// can ask for the same (`visibleToAll`) when it is read-only for the others.
export function visibleTabs(tabs) {
  return tabs.filter((tab) => {
    if (tab.condition && !tab.condition()) {
      tab.items = tab.items.filter(
        (item) => item.extension || item.visibleToAll,
      )
      return tab.items.length > 0
    }
    if (tab.items) {
      tab.items = tab.items.filter((item) => {
        if (item.condition && !item.condition()) return false
        return true
      })
    }
    return true
  })
}
