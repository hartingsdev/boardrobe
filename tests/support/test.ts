import { expect, test as base } from '@playwright/test';

export * from '@playwright/test';

/**
 * Like Playwright's `test`, but every test also fails on an error nobody caught, no matter on which of its
 * pages. `expectedErrors` exempts what a test causes itself. Applies to the context of the test, not to ones created by hand (`browser.newContext`).
 */
export const test = base.extend<{ expectedErrors: RegExp | null; noPageErrors: void }>({
	expectedErrors: [null, { option: true }],
	noPageErrors: [
		async ({ context, expectedErrors }, use) => {
			const errors: string[] = [];
			context.on('weberror', (event) => {
				const { name, message, stack } = event.error();
				errors.push(`${name}: ${message}\n${stack ?? ''}`);
			});
			await use();
			expect(errors.filter((text) => !expectedErrors?.test(text)), 'no uncaught errors in the browser').toEqual([]);
		},
		{ auto: true }
	]
});
