import { describe, expect, it } from 'vitest'
import { addExtensionPages, visibleTabs } from '@/extensions/settingsTabs'

const page = (key, group) => ({ key, label: key, icon: 'puzzle', group })
const deps = {
  component: (p) => ({ page: p.key }),
  label: (text) => `T:${text}`,
}

function tabs(isManager) {
  return [
    { id: 'user', label: 'User', items: [{ key: 'Profile' }] },
    {
      id: 'automation',
      label: 'Automation',
      items: [{ key: 'Flows' }],
      condition: () => isManager,
    },
    {
      id: 'integrations',
      label: 'Integrations',
      items: [{ key: 'ERPNext', condition: () => isManager }],
    },
  ]
}

describe('extension pages in the Settings sidebar', () => {
  it('without pages the tabs are the stock ones', () => {
    const result = visibleTabs(addExtensionPages(tabs(true), [], deps))
    expect(result.map((t) => t.items.map((i) => i.key))).toEqual([
      ['Profile'],
      ['Flows'],
      ['ERPNext'],
    ])
  })

  it('a page joins its group, translated, after the built-in items', () => {
    const result = visibleTabs(
      addExtensionPages(tabs(true), [page('checks', 'automation')], deps),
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

  it('a non-manager keeps only the extension pages of a closed group', () => {
    const result = visibleTabs(
      addExtensionPages(tabs(false), [page('checks', 'automation')], deps),
    )
    expect(result.map((t) => t.id)).toEqual([
      'user',
      'automation',
      'integrations',
    ])
    expect(
      result.find((t) => t.id === 'automation').items.map((i) => i.key),
    ).toEqual(['checks'])
    // built-in item conditions still apply in an open group
    expect(result.find((t) => t.id === 'integrations').items).toEqual([])
  })

  it('a closed group without extension pages disappears as before', () => {
    expect(visibleTabs(tabs(false)).map((t) => t.id)).toEqual([
      'user',
      'integrations',
    ])
  })

  it('a page of a missing group is dropped, the others stay', () => {
    const result = visibleTabs(
      addExtensionPages(
        tabs(true),
        [page('a', 'nope'), page('b', 'user')],
        deps,
      ),
    )
    expect(result.flatMap((t) => t.items.map((i) => i.key))).toEqual([
      'Profile',
      'b',
      'Flows',
      'ERPNext',
    ])
  })

  it('a built-in page marked visibleToAll stays visible in a closed group', () => {
    const list = [
      {
        id: 'system',
        label: 'System',
        items: [{ key: 'General' }, { key: 'Statuses', visibleToAll: true }],
        condition: () => false,
      },
    ]
    const result = visibleTabs(addExtensionPages(list, [], deps))
    expect(result.map((t) => t.items.map((i) => i.key))).toEqual([['Statuses']])

    const manager = [
      {
        id: 'system',
        label: 'System',
        items: [{ key: 'General' }, { key: 'Statuses', visibleToAll: true }],
        condition: () => true,
      },
    ]
    expect(visibleTabs(manager)[0].items.map((i) => i.key)).toEqual([
      'General',
      'Statuses',
    ])
  })
})
