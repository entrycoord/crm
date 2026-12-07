import { describe, expect, it } from 'vitest'
import { addExtensionPages, visibleTabs } from '@/extensions/settingsTabs'
import {
  PERSONAL_SETTINGS_PAGES,
  settingsPageAllowed,
} from '@/extensions/settingsAccess'

const page = (key, group) => ({ key, label: key, icon: 'puzzle', group })
const deps = {
  component: (p) => ({ page: p.key }),
  label: (text) => `T:${text}`,
}

function tabs(featureOn = true) {
  return [
    { id: 'user', label: 'User', items: [{ key: 'Profile' }] },
    { id: 'automation', label: 'Automation', items: [{ key: 'Flows' }] },
    {
      id: 'integrations',
      label: 'Integrations',
      items: [{ key: 'ERPNext', condition: () => featureOn }],
    },
  ]
}

const keys = (result) => result.map((t) => t.items.map((i) => i.key))
const everything = () => true
const onlyPersonal = (key) => key === 'Profile'

describe('extension pages in the Settings sidebar', () => {
  it('without pages the tabs are the stock ones', () => {
    const result = visibleTabs(addExtensionPages(tabs(), [], deps), everything)
    expect(keys(result)).toEqual([['Profile'], ['Flows'], ['ERPNext']])
  })

  it('a page joins its group, translated, after the built-in items', () => {
    const result = visibleTabs(
      addExtensionPages(tabs(), [page('checks', 'automation')], deps),
      everything,
    )
    const automation = result.find((t) => t.id === 'automation')
    expect(automation.items.map((i) => i.key)).toEqual(['Flows', 'checks'])
    expect(automation.items[1]).toMatchObject({
      label: 'T:checks',
      icon: 'puzzle',
      extension: true,
      component: { page: 'checks' },
    })
  })

  it('a user without rights keeps his own pages and the extension pages the server let through', () => {
    const result = visibleTabs(
      addExtensionPages(tabs(), [page('checks', 'automation')], deps),
      onlyPersonal,
    )
    expect(keys(result)).toEqual([['Profile'], ['checks']])
  })

  it('a user without rights sees no built-in page but his own: groups disappear', () => {
    expect(keys(visibleTabs(tabs(), onlyPersonal))).toEqual([['Profile']])
  })

  it('an item condition (feature missing) still hides the page of a manager', () => {
    expect(keys(visibleTabs(tabs(false), everything))).toEqual([
      ['Profile'],
      ['Flows'],
    ])
  })

  it('a page of a missing group is dropped, the others stay', () => {
    const result = visibleTabs(
      addExtensionPages(tabs(), [page('a', 'nope'), page('b', 'user')], deps),
      everything,
    )
    expect(result.flatMap((t) => t.items.map((i) => i.key))).toEqual([
      'Profile',
      'b',
      'Flows',
      'ERPNext',
    ])
  })
})

describe('settingsPageAllowed', () => {
  const never = () => false
  const always = () => true

  it('follows the server answer, whatever the fallback says', () => {
    const access = { General: false, Statuses: true }
    expect(settingsPageAllowed('General', always, access)).toBe(false)
    expect(settingsPageAllowed('Statuses', never, access)).toBe(true)
  })

  it('the personal pages are open even when the boot did not list them', () => {
    for (const key of PERSONAL_SETTINGS_PAGES) {
      expect(settingsPageAllowed(key, never, {})).toBe(true)
      expect(settingsPageAllowed(key, never, undefined)).toBe(true)
    }
  })

  it('a key the server did not list follows the fallback (older boot)', () => {
    expect(settingsPageAllowed('General', always, {})).toBe(true)
    expect(settingsPageAllowed('General', never, {})).toBe(false)
    expect(settingsPageAllowed('General', never, null)).toBe(false)
  })
})
