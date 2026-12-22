import type { Page, Response } from '@playwright/test';

/**
 * Opens an address and waits until the page is ready. Before that, buttons do nothing and links load the next page as a
 * whole; tests about what happens after a press start from here. The time before is the subject of tests/e2e/early.spec.ts.
 */
export async function visit(page: Page, url: string): Promise<Response | null> {
	const response = await page.goto(url);
	await page.waitForFunction(() => window.earlySubmits === undefined);
	return response;
}
