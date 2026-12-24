import { expect, test, type Page } from '../support/test';
import { app, ui } from '../support/ports';

async function signIn(page: Page, path = '/games') {
	await page.goto(path);
	await page.getByRole('button', { name: 'anna' }).click();
	await expect(page).toHaveURL(path);
	// The address is already right before the stylesheet is there. Measuring only starts after that.
	await page.waitForLoadState();
}

const navigation = (page: Page) => page.getByRole('navigation', { name: 'Sections' });

/** Width left to the page: on a computer without the strip for the scrollbar. */
const pageWidth = (page: Page) => page.evaluate(() => document.body.getBoundingClientRect().width);

const overflow = async (page: Page) =>
	Math.max(0, (await page.evaluate(() => document.documentElement.scrollWidth)) - (await pageWidth(page)));

test.describe('app frame', () => {
	test.describe('on a phone', () => {
		// As on real devices: the scrollbar lies over the page and takes no space.
		test.use({ isMobile: true, hasTouch: true });

		for (const width of [320, 390, 719]) {
			test(`at ${width} px the navigation is at the bottom`, async ({ page }) => {
				await page.setViewportSize({ width, height: 800 });
				await signIn(page);
				const box = (await navigation(page).boundingBox())!;
				expect(box.x).toBe(0);
				expect(box.width).toBe(width);
				expect(box.height).toBeLessThan(100);
				expect(box.y + box.height).toBe(800);
				expect(await overflow(page)).toBe(0);
			});
		}
	});

	test.describe('title bar on a phone', () => {
		test.use({ isMobile: true, hasTouch: true, viewport: { width: 390, height: 800 } });

		for (const [path, title] of [['/more', 'My stuff'], ['/more/export', 'Save a copy']] as const) {
			test(`stays at the top of ${path}`, async ({ page }) => {
				await signIn(page, path);
				const heading = page.getByRole('heading', { level: 1, name: title });
				const bar = page.locator('main header');
				expect(await bar.boundingBox()).toMatchObject({ x: 0, y: 0, width: 390 });
				await page.evaluate(() => {
					document.querySelector('main')!.style.minHeight = '3000px';
					scrollTo(0, 900);
				});
				expect((await bar.boundingBox())!.y).toBe(0);
				await expect(heading).toBeInViewport({ ratio: 1 });
			});
		}

		test('covers nothing that gets the focus', async ({ page }) => {
			await signIn(page, '/more');
			await page.evaluate(() => {
				document.querySelector('main')!.style.minHeight = '3000px';
				scrollTo(0, 900);
			});
			const target = page.getByRole('link', { name: /^Connect agent/ });
			await target.focus();
			const bar = (await page.locator('main header').boundingBox())!;
			expect((await target.boundingBox())!.y).toBeGreaterThanOrEqual(bar.height);
		});
	});

	for (const width of [720, 768, 1280]) {
		test(`at ${width} px the navigation is at the top, the name on the left and the sections on the right`, async ({ page }) => {
			await page.setViewportSize({ width, height: 800 });
			await signIn(page);
			const box = (await navigation(page).boundingBox())!;
			expect(box).toMatchObject({ x: 0, y: 0 });
			expect(box.height).toBeLessThan(80);
			const brand = (await navigation(page).getByText('Boardrobe').boundingBox())!;
			expect(brand.x).toBeLessThan(40);
			const links = await navigation(page).getByRole('link').all();
			const boxes = await Promise.all(links.map(async (link) => (await link.boundingBox())!));
			expect(boxes[0].x).toBeGreaterThan(brand.x + brand.width);
			const last = boxes.at(-1)!;
			expect(last.x + last.width).toBeGreaterThan((await pageWidth(page)) - 40);
			for (const { y } of boxes) expect(y).toBe(boxes[0].y);
			// It stays there while scrolling.
			await page.evaluate(() => {
				document.body.style.minHeight = '3000px';
				scrollTo(0, 900);
			});
			expect((await navigation(page).boundingBox())!.y).toBe(0);
			expect(await overflow(page)).toBe(0);
		});
	}

	test('at the bottom there are icon and text, at the top only the text', async ({ page }) => {
		await page.setViewportSize({ width: 390, height: 800 });
		await signIn(page);
		const icons = navigation(page).getByRole('link').locator('svg');
		await expect(icons).toHaveCount(4);
		for (const icon of await icons.all()) await expect(icon).toBeVisible();
		await expect(navigation(page).getByText('Boardrobe')).toBeHidden();
		const drawn = await icons.locator('path').evaluateAll((paths) => paths.map((path) => path.getAttribute('d')));
		expect(new Set(drawn).size).toBe(4);
		await page.setViewportSize({ width: 768, height: 800 });
		for (const icon of await icons.all()) await expect(icon).toBeHidden();
	});

	test('every entry leads to a page and is marked there', async ({ page }) => {
		await page.setViewportSize({ width: 390, height: 800 });
		await signIn(page);
		await expect(navigation(page).getByRole('link')).toHaveText([
			'Games',
			'Diary',
			'Stats',
			'My stuff'
		]);
		for (const name of ['Diary', 'Stats', 'My stuff', 'Games']) {
			const link = navigation(page).getByRole('link', { name });
			expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44);
			await link.click();
			await expect(page.getByRole('heading', { level: 1, name })).toBeVisible();
			await expect(page).toHaveTitle(`${name} – Boardrobe`);
			await expect(navigation(page).locator('[aria-current=page]')).toHaveText(name);
		}
	});

	test('the first tab stop jumps to the content', async ({ page }) => {
		await signIn(page);
		await page.reload();
		await page.keyboard.press('Tab');
		const skip = page.getByRole('link', { name: 'Skip to content' });
		await expect(skip).toBeFocused();
		await expect(skip).toBeInViewport();
		await page.keyboard.press('Enter');
		await expect(page.getByRole('main')).toBeFocused();
	});

	test('an unknown address shows an English error page in the frame', async ({ page }) => {
		await signIn(page);
		const response = await page.goto('/games/does/not/exist');
		expect(response!.status()).toBe(404);
		await expect(page.getByRole('heading', { name: 'This page doesn’t exist' })).toBeVisible();
		await expect(page.getByText('Perhaps it was deleted')).toBeVisible();
		// The section can be told from the start of the path.
		await expect(navigation(page).locator('[aria-current=page]')).toHaveText('Games');
		await page.getByRole('link', { name: 'Go to your games' }).click();
		await expect(page).toHaveURL('/games');
	});

	test('a failed sign-in shows English text and a way back', async ({ page }) => {
		const response = await page.goto('/auth/callback?code=x&state=y');
		expect(response!.status()).toBe(400);
		await expect(page.getByText('The sign-in failed or expired')).toBeVisible();
		await page.getByRole('link', { name: 'Try again' }).click();
		await expect(page.getByRole('button', { name: 'anna' })).toBeVisible();
	});

	test('Caprasimo and Instrument Sans come from the app, and nobody else is asked', async ({ page }) => {
		await signIn(page);
		const urls: string[] = [];
		page.on('request', (request) => urls.push(request.url()));
		await page.goto('/diary');
		await page.evaluate(() => document.fonts.ready);
		const loaded = await page.evaluate(() =>
			[...document.fonts].filter((f) => f.status === 'loaded').map((f) => f.family.replaceAll(/['"]/g, ''))
		);
		expect(loaded).toEqual(expect.arrayContaining(['Caprasimo', 'Instrument Sans Variable']));
		await expect(page.getByRole('heading', { level: 1 })).toHaveCSS('font-family', /^"?Caprasimo/);
		expect(urls.some((url) => url.endsWith('.woff2'))).toBe(true);
		expect(urls.filter((url) => !url.startsWith(`${app}/`) && !url.startsWith('data:'))).toEqual([]);
	});

	test('both fonts have umlauts, ß and English and German punctuation', async ({ page }) => {
		await signIn(page);
		const missing = await page.evaluate(async () => {
			const context = document.createElement('canvas').getContext('2d')!;
			const found: string[] = [];
			// Caprasimo has no capital ß and, of the characters of eastern languages, only Š and š.
			const common = 'ÄÖÜäöüß„“”‘’–…éèñçŠš';
			for (const [family, text] of [['Caprasimo', common], ['Instrument Sans Variable', `${common}ẞŁőžş`]]) {
				await document.fonts.load(`40px "${family}"`, text);
				for (const char of text) {
					// If the character is missing, it comes from the fallback font, which has different widths here.
					const widths = ['monospace', 'serif', 'sans-serif'].map((fallback) => {
						context.font = `40px "${family}", ${fallback}`;
						return context.measureText(char).width;
					});
					if (new Set(widths).size > 1) found.push(`${family}: ${char}`);
				}
			}
			return found;
		});
		expect(missing).toEqual([]);
	});

	test('colours follow the system setting', async ({ page }) => {
		await page.emulateMedia({ colorScheme: 'light' });
		await signIn(page);
		const background = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
		expect(await background()).toBe('rgb(255, 255, 255)');
		await page.emulateMedia({ colorScheme: 'dark' });
		expect(await background()).toBe('rgb(27, 24, 51)');
	});

	test('manifest, icons, licence and robots.txt are there without signing in', async ({ request }) => {
		const manifest = await (await request.get('/manifest.webmanifest')).json();
		const icons: { src: string; sizes: string; purpose?: string }[] = manifest.icons;
		expect(icons.map((icon) => `${icon.sizes} ${icon.purpose ?? 'any'}`).sort()).toEqual([
			'192x192 any',
			'192x192 maskable',
			'512x512 any',
			'512x512 maskable'
		]);
		for (const src of [...icons.map((icon) => icon.src), '/icons/apple-touch-icon.png']) {
			const response = await request.get(src);
			expect(response.status()).toBe(200);
			expect(response.headers()['content-type']).toBe('image/png');
			const size = (await response.body()).readUInt32BE(16);
			expect(size).toBe(Number(/\d+/.exec(src)?.[0] ?? 180));
		}
		for (const font of ['caprasimo', 'instrument-sans']) {
			expect(await (await request.get(`/licenses/${font}.txt`)).text()).toContain('SIL Open Font License');
		}
		expect(await (await request.get('/robots.txt')).text()).toMatch(/User-agent: \*\nDisallow: \/\n/);
	});
});

test.describe('components', () => {
	const sheet = (page: Page) => page.getByRole('dialog', { name: 'A sheet' });
	const opener = (page: Page) => page.getByRole('button', { name: 'Open sheet' });

	let errors: Error[];

	test.beforeEach(async ({ page }) => {
		errors = [];
		page.on('pageerror', (error) => errors.push(error));
		await page.setViewportSize({ width: 390, height: 800 });
		await page.goto(ui);
		await expect(opener(page)).toBeVisible();
	});

	test.afterEach(() => expect(errors).toEqual([]));

	test('Sheet traps the focus, closes with Escape and gives it back', async ({ page }) => {
		await opener(page).focus();
		await page.keyboard.press('Enter');
		await expect(sheet(page)).toBeVisible();
		for (let i = 0; i < 12; i++) {
			// Between the last and the first element lies the browser’s toolbar, then it is `body`.
			const inside = await page.evaluate(() => {
				const active = document.activeElement;
				return active === document.body || !!active?.closest('dialog');
			});
			expect(inside).toBe(true);
			await page.keyboard.press('Tab');
		}
		await page.keyboard.press('Escape');
		await expect(sheet(page)).toBeHidden();
		await expect(opener(page)).toBeFocused();
		// The bound value went along: it can be opened again.
		await page.keyboard.press('Enter');
		await expect(sheet(page)).toBeVisible();
	});

	test('Sheet closes with the button and beside the sheet, not when dragging outwards', async ({
		page
	}) => {
		await opener(page).click();
		const close = sheet(page).getByRole('button', { name: 'Close' });
		const box = (await close.boundingBox())!;
		expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
		await close.click();
		await expect(sheet(page)).toBeHidden();

		await opener(page).click();
		await sheet(page).getByText('Content of the sheet').hover();
		await page.mouse.down();
		await page.mouse.move(195, 20);
		await page.mouse.up();
		await expect(sheet(page)).toBeVisible();

		await page.mouse.click(195, 20);
		await expect(sheet(page)).toBeHidden();
		await expect(opener(page)).toBeFocused();
	});

	test('a cancelled file dialog in the content does not close the Sheet', async ({ page }) => {
		await opener(page).click();
		await sheet(page)
			.getByRole('textbox', { name: 'Note' })
			.evaluate((input) => input.dispatchEvent(new Event('cancel', { bubbles: true })));
		await page.waitForTimeout(100);
		await expect(sheet(page)).toBeVisible();
	});

	test('Sheet gives the focus back even when it is removed while open', async ({ page }) => {
		await opener(page).click();
		await sheet(page).getByRole('button', { name: 'Remove sheet' }).click();
		await expect(sheet(page)).toHaveCount(0);
		await expect(opener(page)).toBeFocused();
	});

	test('Sheet is at the bottom on a phone, otherwise centred, and the background does not scroll', async ({ page }) => {
		await opener(page).click();
		const phone = (await sheet(page).boundingBox())!;
		expect(phone.x).toBe(0);
		expect(phone.width).toBe(await pageWidth(page));
		await expect
			.poll(async () => {
				const box = (await sheet(page).boundingBox())!;
				return box.y + box.height;
			})
			.toBe(800);

		await page.mouse.move(195, 20);
		await page.mouse.wheel(0, 400);
		await page.waitForTimeout(150);
		expect(await page.evaluate(() => scrollY)).toBe(0);

		await page.setViewportSize({ width: 768, height: 800 });
		const desktop = (await sheet(page).boundingBox())!;
		expect(desktop.width).toBe(500);
		expect(desktop.x).toBe(((await pageWidth(page)) - 500) / 2);
		expect(desktop.y).toBeCloseTo((800 - desktop.height) / 2, 0);

		await page.keyboard.press('Escape');
		await page.mouse.wheel(0, 400);
		await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(0);
	});

	test('a message stays visible while the Sheet is open', async ({ page }) => {
		await opener(page).click();
		await sheet(page).getByRole('button', { name: 'Notify in the sheet' }).click();
		const toast = page.getByText('Saved', { exact: true });
		await expect(toast).toBeVisible();
		// Visible also means: nothing lies on top of it, and the sheet does not mute the message.
		const state = await toast.evaluate((element) => {
			const region = element.closest<HTMLElement>('[role=status]')!;
			const box = element.getBoundingClientRect();
			element.style.pointerEvents = 'auto';
			const top = document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2);
			return { onTop: top === element, inDialog: !!region.closest('dialog[open]') };
		});
		expect(state).toEqual({ onTop: true, inDialog: true });
		// At the top of the window, so that it never covers the buttons at the bottom of the sheet.
		expect((await toast.boundingBox())!.y).toBeLessThan(40);
	});

	test('a message can be dismissed, in the sheet and outside it', async ({ page }) => {
		const dismiss = page.getByRole('button', { name: 'Dismiss message' });
		await page.getByRole('button', { name: 'Notify', exact: true }).click();
		const box = (await dismiss.boundingBox())!;
		expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
		await dismiss.click();
		await expect(page.getByText('Outside')).toHaveCount(0);

		await opener(page).click();
		await sheet(page).getByRole('button', { name: 'Notify in the sheet' }).click();
		await dismiss.click();
		await expect(page.getByText('Saved', { exact: true })).toHaveCount(0);
		await expect(sheet(page)).toBeVisible();
	});

	test('a message read out in the sheet is not repeated after closing', async ({
		page
	}) => {
		await opener(page).click();
		await sheet(page).getByRole('button', { name: 'Notify in the sheet' }).click();
		const spoken = page.getByRole('status').filter({ hasText: 'Saved' });
		await expect(spoken).toHaveCount(1);
		await page.keyboard.press('Escape');
		await expect(sheet(page)).toBeHidden();
		// Still to be seen, but no longer in an outlet that is read out.
		await expect(page.getByText('Saved', { exact: true })).toBeVisible();
		await expect(spoken).toHaveCount(0);
		// A new message by the same route is read out again.
		await page.getByRole('button', { name: 'Notify', exact: true }).click();
		await expect(page.getByRole('status').filter({ hasText: 'Outside' })).toBeVisible();
	});

	test('a message read out on the page is not repeated when a sheet opens over it and closes again', async ({ page }) => {
		await page.getByRole('button', { name: 'Notify', exact: true }).click();
		const spoken = page.getByRole('status').filter({ hasText: 'Outside' });
		await expect(spoken).toHaveCount(1);
		await opener(page).click();
		await expect(sheet(page).getByText('Outside')).toBeVisible();
		await expect(spoken).toHaveCount(0);
		await page.keyboard.press('Escape');
		await expect(sheet(page)).toBeHidden();
		await expect(page.getByText('Outside', { exact: true })).toBeVisible();
		await expect(spoken).toHaveCount(0);
	});

	test('a message waits while it is pointed at or has the focus, and gives the focus back', async ({ page }) => {
		await page.clock.install();
		await page.goto(ui);
		const notify = page.getByRole('button', { name: 'Notify', exact: true });
		const message = page.getByText('Outside', { exact: true });
		const dismiss = page.getByRole('button', { name: 'Dismiss message' });
		await notify.press('Enter');
		await message.hover();
		await page.clock.runFor(30_000);
		await expect(message).toBeVisible();
		await page.mouse.move(0, 0);
		await page.clock.runFor(6000);
		await expect(message).toHaveCount(0);

		await notify.press('Enter');
		await dismiss.focus();
		await page.clock.runFor(30_000);
		await expect(message).toBeVisible();
		await page.keyboard.press('Enter');
		await expect(message).toHaveCount(0);
		await expect(notify).toBeFocused();
	});

	test('a problem stays until it is dismissed or something else is to be said', async ({ page }) => {
		await page.clock.install();
		await page.goto(ui);
		await page.getByRole('button', { name: 'Notify of a problem' }).click();
		const problem = page.getByRole('status').filter({ hasText: 'Broken' });
		await page.clock.runFor(60_000);
		await expect(problem).toBeVisible();
		await page.getByRole('button', { name: 'Notify', exact: true }).click();
		await expect(problem).toHaveCount(0);
		await page.clock.runFor(6000);
		await expect(page.getByText('Outside', { exact: true })).toHaveCount(0);
	});

	test('autofocus in the content gets the focus on opening', async ({ page }) => {
		await page.goto(`${ui}/?autofocus`);
		await opener(page).click();
		await expect(sheet(page).getByRole('textbox', { name: 'Note' })).toBeFocused();
	});

	test('checkboxes and radio buttons have 44 px with their label', async ({ page }) => {
		for (const role of ['checkbox', 'radio'] as const) {
			const input = page.getByRole(role, { name: 'Plain' });
			const label = page.locator('label').filter({ has: input });
			expect((await label.boundingBox())!.height).toBeGreaterThanOrEqual(44);
			await label.click();
			await expect(input).toBeChecked();
		}
	});

	test('the page does not jump when a sheet takes away the scrollbar', async ({ page }) => {
		expect(
			await page.evaluate(() => getComputedStyle(document.documentElement).scrollbarGutter)
		).toBe('stable');
	});

	test('a message survives the closing of the Sheet and then disappears', async ({ page }) => {
		await opener(page).click();
		await sheet(page).getByRole('button', { name: 'Done' }).click();
		await expect(sheet(page)).toBeHidden();
		const toast = page.getByRole('status').filter({ hasText: 'Done' });
		await expect(toast).toBeVisible();
		await expect(toast).toHaveCount(0, { timeout: 8000 });
	});

	test('Segmented is a radio group with arrow keys and 44 px per option', async ({ page }) => {
		for (const width of [320, 390]) {
			await page.setViewportSize({ width, height: 800 });
			for (const option of await page.locator('fieldset label').all()) {
				const box = (await option.boundingBox())!;
				expect(box.width).toBeGreaterThanOrEqual(44);
				expect(box.height).toBeGreaterThanOrEqual(44);
			}
			expect(await overflow(page)).toBe(0);
		}
		const group = page.getByRole('group', { name: 'Count' });
		await expect(group.getByRole('radio')).toHaveCount(8);
		await expect(group.getByRole('radio', { name: 'Any' })).toBeChecked();
		await group.getByText('4').click();
		await page.keyboard.press('ArrowRight');
		await expect(group.getByRole('radio', { name: '5' })).toBeChecked();
		// The values keep their type.
		await expect(page.getByTestId('values')).toHaveText('[5,"short",false]');
	});

	test('a form transmits the values of all components', async ({ page }) => {
		const toggle = page.getByRole('button', { name: 'Only here' });
		await expect(toggle).toHaveAttribute('aria-pressed', 'false');
		const title = page.getByRole('textbox', { name: 'Title', exact: true });
		await title.fill('Azure');
		await page.getByRole('button', { name: 'Save' }).click();
		await expect(page.getByTestId('sent')).toHaveText(
			'[["count","0"],["time","short"],["fixed","yes"],["title","Azure"],["place","Here"]]'
		);
		await toggle.click();
		await expect(toggle).toHaveAttribute('aria-pressed', 'true');
		await page.getByRole('button', { name: 'Save' }).click();
		await expect(page.getByTestId('sent')).toContainText('["here","yes"]');
	});

	test('a locked Toggle cannot be switched and keeps its state in the form', async ({ page }) => {
		const locked = page.getByRole('button', { name: 'Locked', exact: true });
		await expect(locked).toBeDisabled();
		await expect(locked).toHaveAttribute('aria-pressed', 'false');
		await locked.click({ force: true });
		await expect(locked).toHaveAttribute('aria-pressed', 'false');
		// Pressed, it stays pressed and sends its value; not pressed, it sends nothing.
		const fixed = page.getByRole('button', { name: 'Locked and pressed' });
		await expect(fixed).toBeDisabled();
		await expect(fixed).toHaveAttribute('aria-pressed', 'true');
		await expect(fixed).toHaveCSS('border-top-style', 'solid');
		await expect(locked).toHaveCSS('border-top-style', 'dashed');
		await page.getByRole('button', { name: 'Save' }).click();
		const sent = await page.getByTestId('sent').textContent();
		expect(sent).toContain('["fixed","yes"]');
		expect(sent).not.toContain('locked');
	});

	test('Field connects label, hint and error with the input', async ({ page }) => {
		const title = page.getByRole('textbox', { name: 'Title', exact: true });
		await expect(title).toHaveAttribute('aria-invalid', 'true');
		await expect(title).toHaveAccessibleDescription(
			'It is on the box Please enter a title.'
		);
		await expect(title).toHaveCSS('border-top-color', 'rgb(176, 27, 54)');
		const place = page.getByRole('combobox', { name: 'Place' });
		await expect(place).not.toHaveAttribute('aria-invalid');
		await expect(place).not.toHaveAttribute('aria-describedby');
	});
});
