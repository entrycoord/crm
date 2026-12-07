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

// The tabs and items the current user may see. `allowed(key)` answers for the built-in pages
// (the server's permission check); an item can add a `condition` of its own (feature present).
// The server already filtered the extension pages, so they are always kept. A group without a
// visible page disappears, so a user without manager rights is left with his own pages only.
export function visibleTabs(tabs, allowed = () => true) {
  return tabs
    .map((tab) => ({
      ...tab,
      items: tab.items.filter(
        (item) =>
          item.extension ||
          ((!item.condition || item.condition()) && allowed(item.key)),
      ),
    }))
    .filter((tab) => tab.items.length > 0)
}
