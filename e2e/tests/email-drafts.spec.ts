import { test, expect, Page, APIRequestContext } from '@playwright/test'
import { LeadPage } from '../pages'
import { callMethod, cleanupE2ERecords, getList, seedLead } from '../helpers'
import { horizontalScrollers } from '../helpers/horizontalScroll'

/**
 * Email drafts of the CRM email box (Settings > Email > Drafts; off by default).
 *
 * Every test switches the feature on through FCRM Settings and puts the settings back afterwards. The leads are
 * the e2e leads (`e2e-*@example.com`), cleaned up at the end. Run on the test site only (`BASE_URL`
 * http://localhost:8280, `FRAPPE_PASSWORD` from the environment), never on demo.localhost.
 */

const SETTINGS = 'FCRM Settings'
const FIELDS = [
	'enable_email_drafts',
	'email_draft_autosave',
	'email_draft_autosave_seconds',
	'email_draft_retention_days',
	'email_draft_expiry_warning_days',
]
const AUTOSAVE_MS = 5000
const SAVED_WAIT = AUTOSAVE_MS + 4000

async function singleValues(request: APIRequestContext) {
	const values: Record<string, unknown> = {}
	for (const field of FIELDS) {
		values[field] = await callMethod(request, 'frappe.client.get_single_value', {
			doctype: SETTINGS,
			field,
		})
	}
	// a switch that was never written reads as empty: that is "off"
	values.enable_email_drafts = values.enable_email_drafts ?? 0
	return values
}

// One call for all fields. The test database is shared with other runs, so a lock timeout is tried again.
async function setSettings(request: APIRequestContext, values: Record<string, unknown>) {
	for (let attempt = 1; ; attempt++) {
		try {
			await callMethod(request, 'frappe.client.set_value', {
				doctype: SETTINGS,
				name: SETTINGS,
				fieldname: values,
			})
			return
		} catch (error) {
			if (attempt >= 4 || !String(error).includes('Deadlock')) throw error
			await new Promise((resolve) => setTimeout(resolve, 500 * attempt))
		}
	}
}

const ON = {
	enable_email_drafts: 1,
	email_draft_autosave: 1,
	email_draft_autosave_seconds: '5',
	email_draft_retention_days: 90,
	email_draft_expiry_warning_days: 14,
}

const draftsOf = (request: APIRequestContext, doctype: string, name: string) =>
	getList<{ name: string; content: string; saved_by: string; reference_doctype: string }>(request, 'CRM Email Draft', {
		fields: ['name', 'content', 'saved_by', 'reference_doctype'],
		filters: { reference_doctype: doctype, reference_name: name },
	})

const editor = (page: Page) => page.locator('[contenteditable="true"]').first()
const state = (page: Page) => page.locator('[data-testid="email-draft-status"]')

async function openReply(page: Page, lead: string) {
	const leadPage = new LeadPage(page)
	await leadPage.goto(lead)
	await page.getByRole('button', { name: 'Reply' }).first().click()
	await expect(editor(page)).toBeVisible()
}

async function type(page: Page, text: string) {
	await editor(page).click()
	await page.keyboard.type(text)
}

test.describe('Email drafts', () => {
	let original: Record<string, unknown>

	test.beforeEach(async ({ request }) => {
		original = await singleValues(request)
		await setSettings(request, ON)
	})

	test.afterEach(async ({ request }) => {
		await setSettings(request, original)
		const left = await getList<{ name: string }>(request, 'CRM Email Draft', { fields: ['name'], limit: 500 })
		for (const draft of left) {
			await callMethod(request, 'crm.api.email_draft.delete_draft', { name: draft.name }).catch(() => undefined)
		}
	})

	test.afterAll(async ({ request }) => {
		await cleanupE2ERecords(request)
	})

	test('with drafts off the email box has no draft controls and saves nothing on the server', async ({
		page,
		request,
	}) => {
		await setSettings(request, { enable_email_drafts: 0 })
		const lead = await seedLead(request)
		await openReply(page, lead.name)
		await type(page, 'Off means off')
		await page.waitForTimeout(SAVED_WAIT)
		await expect(page.locator('[data-testid="email-drafts-button"]')).toHaveCount(0)
		await expect(page.locator('[data-testid="email-draft-save"]')).toHaveCount(0)
		expect(await draftsOf(request, 'CRM Lead', lead.name)).toEqual([])
	})

	test('typing is saved by itself, survives a reload, and sending deletes the draft', async ({ page, request }) => {
		const lead = await seedLead(request)
		const body = `Autosaved ${Date.now()}`
		await openReply(page, lead.name)
		await type(page, body)
		await expect(state(page)).toHaveAttribute('data-state', 'saved', { timeout: SAVED_WAIT })
		const saved = await draftsOf(request, 'CRM Lead', lead.name)
		expect(saved).toHaveLength(1)
		expect(saved[0].content).toContain(body)
		expect(saved[0].saved_by).toBe('Auto')

		// the reload brings the text back and the Reply button counts the draft
		await page.reload()
		await page.waitForLoadState('networkidle')
		await expect(page.locator('[data-testid="reply-drafts-badge"]')).toHaveText('1')
		await page.getByRole('button', { name: 'Reply' }).first().click()
		await expect(editor(page)).toContainText(body)

		// sent first, deleted after. The test site has no outgoing mailbox, so the answer of core `make` is faked:
		// this test is about what the box does with its draft once the send went through.
		await page.route('**/api/method/frappe.core.doctype.communication.email.make', (route) =>
			route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify({ message: {} }) }),
		)
		await page.getByRole('button', { name: /^Send(\s*\(.*\))?$/ }).click()
		await expect
			.poll(async () => (await draftsOf(request, 'CRM Lead', lead.name)).length, { timeout: 15000 })
			.toBe(0)
		await expect(page.locator('[data-testid="reply-drafts-badge"]')).toHaveCount(0)
		await page.unroute('**/api/method/frappe.core.doctype.communication.email.make')
	})

	test('a failed send leaves the text and the draft alone', async ({ page, request }) => {
		const lead = await seedLead(request)
		await openReply(page, lead.name)
		await type(page, 'Stays after a failed send')
		await expect(state(page)).toHaveAttribute('data-state', 'saved', { timeout: SAVED_WAIT })
		await page.route('**/api/method/frappe.core.doctype.communication.email.make', (route) =>
			route.fulfill({
				status: 417,
				contentType: 'application/json',
				body: JSON.stringify({ exc_type: 'ValidationError', _server_messages: '[]' }),
			}),
		)
		await page.getByRole('button', { name: /^Send(\s*\(.*\))?$/ }).click()
		await page.waitForTimeout(2000)
		expect(await draftsOf(request, 'CRM Lead', lead.name)).toHaveLength(1)
		await page.unroute('**/api/method/frappe.core.doctype.communication.email.make')
	})

	test('a second draft: New email keeps the first one in the popup, and a card resumes it', async ({
		page,
		request,
	}) => {
		const lead = await seedLead(request)
		await openReply(page, lead.name)
		await type(page, 'First draft text')
		await expect(state(page)).toHaveAttribute('data-state', 'saved', { timeout: SAVED_WAIT })

		await page.locator('[data-testid="email-drafts-button"]').click()
		await page.getByRole('button', { name: 'New email' }).click()
		await type(page, 'Second draft text')
		await expect(state(page)).toHaveAttribute('data-state', 'saved', { timeout: SAVED_WAIT })
		expect(await draftsOf(request, 'CRM Lead', lead.name)).toHaveLength(2)

		await page.locator('[data-testid="email-drafts-button"]').click()
		const cards = page.locator('[data-testid="email-draft-card"]')
		await expect(cards).toHaveCount(1)
		await expect(cards.first()).toContainText('First draft text')
		await cards.first().click()
		await expect(editor(page)).toContainText('First draft text')

		// deleting from the popup asks first
		await page.locator('[data-testid="email-drafts-button"]').click()
		await page.locator('[data-testid="email-draft-card"]').first().getByRole('button').first().click()
		await page.getByRole('button', { name: 'Delete', exact: true }).click()
		await expect(page.locator('[data-testid="email-draft-card"]')).toHaveCount(0)
		expect(await draftsOf(request, 'CRM Lead', lead.name)).toHaveLength(1)
	})

	test('Discard asks, then removes the draft', async ({ page, request }) => {
		const lead = await seedLead(request)
		await openReply(page, lead.name)
		await type(page, 'To be discarded')
		await expect(state(page)).toHaveAttribute('data-state', 'saved', { timeout: SAVED_WAIT })
		await page.getByRole('button', { name: 'Discard' }).click()
		await page.getByRole('button', { name: 'Discard' }).last().click()
		await expect
			.poll(async () => (await draftsOf(request, 'CRM Lead', lead.name)).length, { timeout: 10000 })
			.toBe(0)
	})

	test('offline: typing goes on, the state turns amber, the text is kept and saved when the connection is back', async ({
		page,
		context,
		request,
	}) => {
		const lead = await seedLead(request)
		await openReply(page, lead.name)
		await type(page, 'Before the connection drops')
		await expect(state(page)).toHaveAttribute('data-state', 'saved', { timeout: SAVED_WAIT })
		await context.setOffline(true)
		await page.keyboard.type(' and after')
		await expect(state(page)).toHaveAttribute('data-state', 'error', { timeout: SAVED_WAIT + 5000 })
		await expect(editor(page)).toContainText('and after')
		await context.setOffline(false)
		await expect(state(page)).toHaveAttribute('data-state', 'saved', { timeout: 20000 })
		const [draft] = await draftsOf(request, 'CRM Lead', lead.name)
		expect(draft.content).toContain('and after')
	})

	test('two tabs: the late one gets a conflict notice and nothing is overwritten', async ({ page, request }) => {
		const lead = await seedLead(request)
		await openReply(page, lead.name)
		await type(page, 'Tab one text')
		await expect(state(page)).toHaveAttribute('data-state', 'saved', { timeout: SAVED_WAIT })
		const [draft] = await draftsOf(request, 'CRM Lead', lead.name)
		// "another tab" saves the same draft in between
		const full = await callMethod<{ modified: string; recipients: string; subject: string }>(
			request,
			'crm.api.email_draft.get_draft',
			{ name: draft.name },
		)
		await callMethod(request, 'crm.api.email_draft.save_draft', {
			payload: {
				reference_doctype: 'CRM Lead',
				reference_name: lead.name,
				content: '<p>Written in the other tab</p>',
				recipients: full.recipients,
				subject: full.subject,
				last_edit_source: 'tab-two',
			},
			name: draft.name,
			expected_modified: full.modified,
		})
		await page.keyboard.type(' more')
		await expect(page.locator('[data-bar="conflict"]')).toBeVisible({ timeout: SAVED_WAIT + 4000 })
		expect((await draftsOf(request, 'CRM Lead', lead.name))[0].content).toContain('Written in the other tab')
		await page.getByRole('button', { name: 'Save as copy' }).click()
		await expect
			.poll(async () => (await draftsOf(request, 'CRM Lead', lead.name)).length, { timeout: 10000 })
			.toBe(2)
	})

	test('My drafts lists the drafts and a card opens the record with the draft in the box', async ({
		page,
		request,
	}) => {
		const lead = await seedLead(request)
		await openReply(page, lead.name)
		await type(page, 'Found on the global page')
		await expect(state(page)).toHaveAttribute('data-state', 'saved', { timeout: SAVED_WAIT })

		await page.goto('/crm/drafts')
		const card = page.locator('[data-testid="email-draft-card"]', { hasText: 'Found on the global page' })
		await expect(card).toBeVisible()
		await card.click()
		await expect(page).toHaveURL(new RegExp(`/crm/leads/${lead.name}`))
		await expect(editor(page)).toContainText('Found on the global page')
	})

	for (const width of [390, 1366]) {
		test(`the popup and My drafts do not scroll sideways at ${width}px`, async ({ page, request }) => {
			await page.setViewportSize({ width, height: 900 })
			const lead = await seedLead(request)
			await openReply(page, lead.name)
			await type(page, 'A draft with a long text '.repeat(12))
			await expect(state(page)).toHaveAttribute('data-state', 'saved', { timeout: SAVED_WAIT })
			await page.locator('[data-testid="email-drafts-button"]').click()
			await page.getByRole('button', { name: 'New email' }).click()
			await page.locator('[data-testid="email-drafts-button"]').click()
			await expect(page.locator('[data-testid="email-draft-card"]').first()).toBeVisible()
			expect(await horizontalScrollers(page, '[data-testid="email-drafts-modal"]')).toEqual([])
			await page.keyboard.press('Escape')

			await page.goto('/crm/drafts')
			await expect(page.locator('[data-testid="email-draft-card"]').first()).toBeVisible()
			expect(await horizontalScrollers(page, '[data-testid="my-drafts"]')).toEqual([])
		})
	}

	test('the settings page is reached from Settings > Email and switches the feature', async ({ page, request }) => {
		await setSettings(request, { enable_email_drafts: 0 })
		await page.goto('/crm/leads/view/list')
		await page.waitForLoadState('networkidle')
		await page.getByRole('navigation').first().getByRole('button').first().click()
		await page.getByRole('menuitem', { name: /^Settings$/ }).click()
		await page.locator('[data-page="Drafts"]').click()
		const root = page.locator('[data-testid="email-draft-settings"]')
		await expect(root).toBeVisible()
		await root.locator('input[type="checkbox"], [role="switch"]').first().click()
		await page.getByRole('button', { name: 'Update' }).click()
		await expect
			.poll(async () => callMethod(request, 'frappe.client.get_single_value', { doctype: SETTINGS, field: 'enable_email_drafts' }))
			.toBeTruthy()
		await expect(root.getByRole('button', { name: 'Preview cleanup' })).toBeVisible()
	})
})
