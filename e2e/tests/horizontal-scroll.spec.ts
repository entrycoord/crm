import { test, expect, Page } from '@playwright/test'
import { horizontalScrollers } from '../helpers/horizontalScroll'

/**
 * Rule 13 guard: no Settings page, dialog or dropdown may scroll sideways.
 *
 * The page list is read at runtime from the Settings sidebar (`[data-page]`), so
 * pages registered through `window.extensions.settings_pages` are walked too, the
 * same for every later settings page. Nothing is allow-listed inside the Settings
 * dialog; list/kanban/tab-bar tables are outside the scanned scopes.
 */

const WIDTHS = [1280, 1366, 1760]
const SETTINGS = '[role="dialog"]'

async function openSettings(page: Page) {
	// the first sidebar button is the user/brand menu
	await page.locator('button.h-12').first().click()
	await page.getByRole('menuitem', { name: /^(Settings|Beállítások)$/ }).click()
	await expect(page.locator('[data-page]').first()).toBeVisible()
}

for (const width of WIDTHS) {
	test.describe(`at ${width}px`, () => {
		test.use({ viewport: { width, height: 900 } })

		test('no Settings page scrolls sideways', async ({ page }) => {
			await page.goto('/crm/leads/view/list')
			await page.waitForLoadState('networkidle')
			await openSettings(page)

			const keys = await page
				.locator('[data-page]')
				.evaluateAll((els) => els.map((el) => el.getAttribute('data-page') as string))
			expect(keys.length).toBeGreaterThan(5)

			const offenders: Record<string, unknown> = {}
			for (const key of keys) {
				await page.locator(`[data-page="${key}"]`).click()
				await page.waitForTimeout(800)
				// a page that another app loads into the dialog (src/extensions) is drawn once its
				// bundle has loaded and mounted; measure it then (an error card is measured too)
				await expect(page.locator('[data-extension-state="loading"]')).toHaveCount(0, {
					timeout: 15000,
				})
				const found = await horizontalScrollers(page, SETTINGS)
				// the content box clips sideways overflow (rule 13 safety net); a page that
				// still pushes it wider than it is would lose text silently
				const clipped = await page
					.locator('[data-settings-content]')
					.evaluate((el) => el.scrollWidth - el.clientWidth)
				if (found.length || clipped > 1) offenders[key] = { found, clipped }
			}
			expect(offenders).toEqual({})
		})

		test('Link dropdown does not scroll sideways', async ({ page }) => {
			await page.goto('/crm/leads/view/list')
			await page.waitForLoadState('networkidle')
			await page
				.locator('#app-header')
				.getByRole('button', { name: /^(Create|Létrehozás)$/ })
				.click()
			const dialog = page.getByRole('dialog')
			await expect(dialog).toBeVisible()

			// every Link field opens the same Autocomplete listbox
			const triggers = dialog.locator('button:has(.lucide-chevron-down)')
			const count = await triggers.count()
			expect(count).toBeGreaterThan(0)
			const offenders: unknown[] = []
			for (let i = 0; i < Math.min(count, 6); i++) {
				await triggers.nth(i).click()
				await page.waitForTimeout(600)
				const lists = page.locator('[role="listbox"]')
				if (await lists.count()) {
					const found = await page.evaluate(() =>
						Array.from(document.querySelectorAll('[role="listbox"]'))
							.filter((el) => el.scrollWidth > el.clientWidth + 1)
							.map((el) => ({
								cls: String(el.className).slice(0, 80),
								scrollWidth: el.scrollWidth,
								clientWidth: el.clientWidth,
							})),
					)
					offenders.push(...found)
				}
				await page.keyboard.press('Escape')
			}
			expect(offenders).toEqual([])
		})
	})
}
