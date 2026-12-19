import { expect, test as base } from '@playwright/test';

export * from '@playwright/test';

/**
 * Wie `test` von Playwright, aber jeder Test scheitert auch an einem Fehler, den niemand abgefangen hat, gleich auf
 * welcher seiner Seiten. `expectedErrors` nimmt aus, was ein Test selbst herbeiführt. Gilt für den Kontext des Tests, nicht für selbst angelegte (`browser.newContext`).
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
			expect(errors.filter((text) => !expectedErrors?.test(text)), 'keine nicht abgefangenen Fehler im Browser').toEqual([]);
		},
		{ auto: true }
	]
});
