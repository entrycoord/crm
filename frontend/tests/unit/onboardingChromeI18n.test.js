import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

it('opens the Accounts settings by its stable identifier', () => {
  const general = readFileSync(resolve('src/components/Settings/GeneralSettings.vue'), 'utf8')
  expect(general).toContain("activeSettingsPage = 'Accounts'")
})

it('keeps saved view labels as user data', () => {
  const sidebar = readFileSync(resolve('src/components/Layouts/AppSidebar.vue'), 'utf8')
  expect(sidebar.includes('link.translate === false ? link.label : __(link.label)')).toBe(true)
  expect(sidebar.includes('translate: false,\n      icon: getIcon(view.route_name')).toBe(true)
})
