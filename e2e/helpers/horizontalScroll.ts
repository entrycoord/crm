import { Page } from '@playwright/test'

export interface HorizontalScroller {
	tag: string
	cls: string
	scrollWidth: number
	clientWidth: number
}

/**
 * Elements inside `scope` that can be scrolled sideways: computed overflow-x is
 * auto/scroll and the content is wider than the box. `allow` are CSS selectors of
 * tables/tab bars that scroll on purpose (rule 13 covers settings, dialogs,
 * dropdowns and sidebars, not data tables).
 */
export async function horizontalScrollers(
	page: Page,
	scope: string,
	allow: string[] = [],
): Promise<HorizontalScroller[]> {
	return page.evaluate(
		({ scope, allow }) => {
			const root = document.querySelector(scope)
			if (!root) return [{ tag: 'MISSING', cls: scope, scrollWidth: 0, clientWidth: 0 }]
			const found: HorizontalScroller[] = []
			const check = (el: Element) => {
				if (allow.some((selector) => el.closest(selector))) return
				const style = getComputedStyle(el)
				if (!['auto', 'scroll'].includes(style.overflowX)) return
				if (el.clientWidth > 0 && el.scrollWidth > el.clientWidth + 1) {
					found.push({
						tag: el.tagName,
						cls: String(el.className || '').slice(0, 120),
						scrollWidth: el.scrollWidth,
						clientWidth: el.clientWidth,
					})
				}
			}
			check(root)
			root.querySelectorAll('*').forEach(check)
			return found
		},
		{ scope, allow },
	)
}
