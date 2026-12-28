import { describe, expect, it } from 'vitest'
import settings from '@/components/Settings/Settings.vue?raw'

// Settings pages are addressed by a stable English key; the visible label is translated.
const sources = import.meta.glob('/src/**/*.{vue,js}', {
  query: '?raw',
  import: 'default',
  eager: true,
})

function itemKeys(source) {
  return [...source.matchAll(/^ {10}key: '([^']+)',$/gm)].map((m) => m[1])
}

describe('settings navigation keys', () => {
  it('every page item has a stable English key next to its translated label', () => {
    const labels = [
      ...settings.matchAll(
        /^ {10}label: (?:__\('([^']+)'\)|user\.value\.full_name),$/gm,
      ),
    ]
    expect(labels.length).toBeGreaterThan(10)
    expect(itemKeys(settings).length).toBe(labels.length)
  })

  it('every deep link used elsewhere resolves to an existing key', () => {
    const keys = new Set(itemKeys(settings))
    const used = new Set()
    for (const [path, source] of Object.entries(sources)) {
      if (path.endsWith('Settings/Settings.vue')) continue
      for (const m of source.matchAll(
        /activeSettingsPage(?:\.value)? = '([^']+)'/g,
      ))
        used.add(m[1])
    }
    expect(used.size).toBeGreaterThanOrEqual(3)
    for (const page of used) expect(keys.has(page), page).toBe(true)
  })

  it('selection compares keys, so a translated label does not break English deep links', () => {
    const body = settings.match(
      /function setActiveTab\(tabName\) \{([\s\S]*?)\n\}\n/,
    )[1]
    // a page the user cannot see falls back to the next one they can see
    const nextVisiblePage = settings.match(
      /function nextVisiblePage\(tabName, pages\) \{[\s\S]*?\n\}\n/,
    )[0]
    const tabs = {
      value: [
        {
          items: [
            { key: 'Profile', label: 'Profil' },
            { key: 'Accounts', label: 'Fiókok' },
          ],
        },
      ],
    }
    const activeTab = { value: null }
    const setActiveTab = new Function(
      'tabs',
      'activeTab',
      'allTabs',
      'tabName',
      `${nextVisiblePage}${body}`,
    )
    setActiveTab(tabs, activeTab, tabs, 'Accounts')
    expect(activeTab.value.label).toBe('Fiókok')
    setActiveTab(tabs, activeTab, tabs, 'Nincs ilyen')
    expect(activeTab.value.key).toBe('Profile')
  })

  it('the template keys items, marks them active and writes the page by key', () => {
    expect(settings).toContain(':data-page="item.key"')
    // openPage(key) writes activeSettingsPage = key (and opens the page on the phone layout)
    expect(settings).toContain('@click="openPage(item.key)"')
    expect(settings).toContain('activeSettingsPage.value = key')
    expect(settings).not.toContain('activeSettingsPage = item.label')
    expect(settings).toContain(':label="item.label"')
  })
})
