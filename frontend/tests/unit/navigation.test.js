import { getNavigationItems, navigationItems } from '@/utils/navigation'
import { emailDraftsEnabled } from '@/email-drafts/useEmailDraftConfig'

describe('navigationItems', () => {
  it('uses unique route names', () => {
    const routes = navigationItems.map((item) => item.route)
    expect(new Set(routes).size).toBe(routes.length)
  })

  it('omits desktop-only destinations on mobile', () => {
    const mobileRoutes = getNavigationItems({ mobile: true }).map(
      (item) => item.route,
    )
    expect(mobileRoutes).not.toContain('Home')
    expect(mobileRoutes).not.toContain('Dashboard')
    expect(mobileRoutes).not.toContain('Calendar')
    expect(mobileRoutes).toContain('Leads')
  })

  it('offers My Drafts only while email drafts are switched on', () => {
    const routes = () => getNavigationItems().map((item) => item.route)
    const before = emailDraftsEnabled.value
    emailDraftsEnabled.value = false
    expect(navigationItems.map((item) => item.route)).toContain('MyDrafts')
    expect(routes()).not.toContain('MyDrafts')
    emailDraftsEnabled.value = true
    expect(routes()).toContain('MyDrafts')
    emailDraftsEnabled.value = before
  })
})
