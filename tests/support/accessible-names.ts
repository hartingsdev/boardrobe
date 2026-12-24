import type { Page } from '@playwright/test';

/**
 * The names of all elements with this role as Chromium hands them to a screen reader. Playwright computes names of its
 * own from the page, and those differ: they contain a space between two words that the browser leaves out.
 */
export async function browserNames(page: Page, role: string): Promise<string[]> {
	const session = await page.context().newCDPSession(page);
	try {
		const { nodes } = await session.send('Accessibility.getFullAXTree');
		return nodes.filter((node) => !node.ignored && node.role?.value === role).map((node) => String(node.name?.value ?? ''));
	} finally {
		await session.detach();
	}
}
