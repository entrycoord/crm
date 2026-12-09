import { describe, expect, it } from 'vitest'
import settings from '@/components/Settings/Settings.vue?raw'

// On a phone the Settings page list and the open page take turns. An extension page ships its own CSS
// (e.g. an unscoped `.flex { display: flex }` after the CRM's `.hidden`), so a `hidden` class could not
// switch a pane off reliably (N3: the page list stayed, the page got width 0). An inline style cannot be overridden.
function openingTag(marker) {
  const start = settings.indexOf(marker)
  expect(start).toBeGreaterThan(-1)
  return settings.slice(
    settings.lastIndexOf('<div', start),
    settings.indexOf('>\n', start),
  )
}

describe('Settings mobile panes', () => {
  it.each([
    [
      'page list',
      'ref="sidebarContainer"',
      'v-show="!(isMobileView && mobilePageOpen)"',
    ],
    [
      'open page',
      'data-settings-content',
      'v-show="!isMobileView || mobilePageOpen"',
    ],
  ])(
    'the %s is switched with v-show, not a hidden class',
    (_name, marker, vShow) => {
      const tag = openingTag(marker)
      expect(tag).toContain(vShow)
      expect(tag).not.toMatch(/['"\s]hidden['"\s]/)
    },
  )
})
