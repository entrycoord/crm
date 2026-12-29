import { test, expect, Page } from '@playwright/test'
import { clippedContent, horizontalScrollers, overflowingParent } from '../helpers/horizontalScroll'
import { cleanupE2ERecords, seedLead } from '../helpers'

/**
 * Rule 13 guard: no Settings page, dialog or dropdown may scroll sideways.
 *
 * The page list is read at runtime from the Settings sidebar (`[data-page]`), so
 * pages registered through `window.extensions.settings_pages` are walked too, the
 * same for every later settings page. Nothing is allow-listed inside the Settings
 * dialog; list/kanban/tab-bar tables are outside the scanned scopes.
 *
 * The email and comment composers of a lead wrap their toolbar (and the recipients row) instead of scrolling.
 *
 * The tabs other apps add to the Lead page (`window.extensions.record_tabs`, hook
 * `crm_record_tabs`) are walked too; without any registered tab that test is skipped.
 */

const WIDTHS = [1280, 1366, 1760]
const SETTINGS = '[role="dialog"]'

async function openSettings(page: Page) {
	// the first sidebar button is the app (brand) menu
	await page.getByRole('navigation').first().getByRole('button').first().click()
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

		test('no record tab of another app scrolls sideways', async ({ page }) => {
			await page.goto('/crm/leads/view/list')
			await page.waitForLoadState('networkidle')
			const labels = await page.evaluate(() =>
				// eslint-disable-next-line @typescript-eslint/no-explicit-any
				((window as any).extensions?.record_tabs || [])
					.filter((tab: { doctypes?: string[] }) => !tab.doctypes || tab.doctypes.includes('CRM Lead'))
					.map((tab: { label: string }) => tab.label),
			)
			test.skip(!labels.length, 'no record tab is registered on this site')

			// the first lead of the list
			await page.locator('a[href^="/crm/leads/"]').first().click()
			await page.waitForLoadState('networkidle')
			const offenders: Record<string, unknown> = {}
			for (const label of labels) {
				await page.getByRole('tab', { name: label, exact: true }).click()
				await expect(page.locator('[data-extension-state="loading"]')).toHaveCount(0, {
					timeout: 15000,
				})
				const found = await horizontalScrollers(page, '[data-extension-record-tab]')
				if (found.length) offenders[label] = found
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
			// the fields of the create form load after the dialog opens
			await expect(triggers.first()).toBeVisible({ timeout: 15000 })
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

test.describe('composer toolbars', () => {
	// narrow enough that the formatting buttons do not fit in one row
	test.use({ viewport: { width: 1000, height: 900 } })

	test.afterAll(async ({ request }) => {
		await cleanupE2ERecords(request)
	})

	test('the email and comment composers wrap their toolbar instead of scrolling', async ({ page, request }) => {
		const lead = await seedLead(request)
		await page.goto(`/crm/leads/${lead.name}`)
		await page.waitForLoadState('networkidle')

		const offenders: Record<string, unknown> = {}
		for (const [key, opener] of [
			['email', page.getByRole('button', { name: 'Reply' }).first()],
			['comment', page.getByRole('button', { name: 'Comment', exact: true }).first()],
		] as const) {
			await opener.click()
			const toolbar = '[data-testid="composer-toolbar"]'
			await expect(page.locator(toolbar).last()).toBeVisible()
			const found = [
				...(await horizontalScrollers(page, toolbar)),
				...(await clippedContent(page, toolbar)),
				...(await overflowingParent(page, toolbar)),
			]
			if (found.length) offenders[key] = found
			// wrapped: the toolbar is taller than one row of buttons
			const height = await page
				.locator(toolbar)
				.last()
				.evaluate((el) => el.getBoundingClientRect().height)
			expect(height, `${key} toolbar wraps onto a second row`).toBeGreaterThan(40)
			if (key === 'email') {
				// the To row: the Cc / Bcc buttons wrap under the address box instead of running off the pane
				const row = '[data-testid="composer-recipients"]'
				const clipped = [
					...(await horizontalScrollers(page, row)),
					...(await clippedContent(page, row)),
					...(await overflowingParent(page, row)),
				]
				if (clipped.length) offenders['email recipients'] = clipped
			}
		}
		expect(offenders).toEqual({})
	})
})
