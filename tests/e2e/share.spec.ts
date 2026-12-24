import { readFile } from 'node:fs/promises';
import type { APIRequestContext, Browser } from '@playwright/test';
import { expect, test, type Page } from '../support/test';
import { app, freshUser, keyFor, linkFor, newGame, newLocation, restOk, signInAs, withDb } from '../support/api';
import { daysAgo, onOneDay } from '../support/days';
import { picture } from '../support/pictures';
import { visit } from '../support/ready';

// Links to the shelf: making them, and what somebody without an account gets with one.

/** The addresses in the list, newest link first. */
const addresses = (page: Page) => page.locator('code');
const toast = (page: Page, text: string) => page.getByRole('status').filter({ hasText: text });
const entry = (page: Page, name: string) => page.getByRole('main').getByRole('listitem').filter({ hasText: name });

/** Signed in, on the page for sharing. */
async function owner(page: Page): Promise<string> {
	const user = freshUser('share');
	await signInAs(page.context(), user);
	await page.goto('/more/share');
	return user;
}

/** Everything a shelf can hold that is nobody’s business, all of it with “Secret”. */
async function shelf() {
	const user = freshUser('shared');
	const key = keyFor(user);
	const place = await newLocation(key, 'SecretPlace');
	const cellar = await newLocation(key, 'SecretCellar');
	const azul = await newGame(key, place, {
		title: 'Azul',
		minPlayers: 2,
		maxPlayers: 4,
		minMinutes: 30,
		maxMinutes: 45,
		bestPlayers: [2],
		poorPlayers: [4],
		categories: ['SecretCategory'],
		tags: ['SecretTag'],
		note: 'SecretNote',
		description: 'SecretDescription',
		edition: 'SecretEdition',
		rulesUrl: 'https://example.org/SecretRules',
		expansions: [{ name: 'SecretExpansion' }],
		newExplainers: ['SecretExplainer']
	});
	await newGame(key, cellar, { title: 'Dominion', minPlayers: 2, maxPlayers: 4, maxMinutes: 30 });
	await newGame(key, cellar, { title: 'Wingspan', minPlayers: 1, maxPlayers: 5, maxMinutes: 70 });
	const archived = await newGame(key, place, { title: 'SecretArchived' });
	await restOk(key, 'POST', '/plays', { gameId: azul.id, newPlayers: ['SecretPerson'], guests: ['SecretGuest'], note: 'SecretPlay' }, 201);
	await restOk(key, 'POST', `/games/${archived.id}/archive`, {});
	return { user, key, azul: azul.id as number, archived: archived.id as number };
}

/** A browser that has never been here. */
async function visitor(browser: Browser, options: Parameters<Browser['newContext']>[0] = {}) {
	const context = await browser.newContext({ baseURL: app, ...options });
	return { context, page: await context.newPage() };
}

const HEADERS = {
	'cache-control': 'private, no-store',
	'referrer-policy': 'no-referrer',
	'x-robots-tag': 'noindex, nofollow',
	vary: 'Accept-Language'
};

test('from the list of games to a link that can be copied again at any time', async ({ page, context, browser }) => {
	await context.grantPermissions(['clipboard-read', 'clipboard-write']);
	const user = freshUser('share');
	const key = keyFor(user);
	await newGame(key, await newLocation(key), { title: 'Azul' });
	await signInAs(context, user);
	await page.goto('/games');
	const share = page.getByRole('link', { name: 'Share your shelf' });
	const add = page.getByRole('link', { name: 'Add game', exact: true });
	const [one, other] = [(await share.boundingBox())!, (await add.boundingBox())!];
	expect(Math.abs(one.y - other.y)).toBeLessThan(1);
	expect(one.width).toBeGreaterThanOrEqual(44);
	await share.click();
	await expect(page).toHaveURL('/more/share');
	await expect(page.getByText('No link yet')).toBeVisible();

	await expect(page.getByRole('radio', { name: '30 days' })).toBeChecked();
	await page.getByRole('radio', { name: '7 days' }).check();
	await page.getByLabel('Who is the link for?').fill('New year');
	await page.getByLabel('Which name should be at the top?').fill('Kim');
	await page.getByRole('button', { name: 'Create link' }).click();
	await expect(toast(page, 'Link created. You can copy or share it now.')).toBeVisible();
	const item = entry(page, 'New year');
	await expect(item.getByRole('heading', { name: /^New year/ })).toBeFocused();
	await expect(page.getByLabel('Who is the link for?')).toHaveValue('');
	const link = item.locator('code');
	await expect(link).toHaveText(new RegExp(`^${app}/s/[\\w-]{43}$`));
	const url = (await link.textContent())!;
	const token = url.split('/').at(-1)!;
	expect(page.url()).not.toContain(token);
	expect(await page.title()).not.toContain(token);
	// The next stop for the keyboard; without the sharing of the system, copying comes first.
	await page.keyboard.press('Tab');
	await expect(item.getByRole('button', { name: /^Copy link: New year, created on / })).toBeFocused();
	await page.keyboard.press('Enter');
	await expect(toast(page, 'Copied.')).toBeVisible();
	expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(url);
	await expect(item).toContainText('Works until');
	await expect(item.getByRole('heading')).toHaveAccessibleName('New year Title for visitors: Kim’s games');

	const guest = await visitor(browser);
	await guest.page.goto(url);
	await expect(guest.page.getByRole('heading', { name: 'Kim’s games', level: 1 })).toBeVisible();
	await expect(guest.page.getByText('Azul')).toBeVisible();

	// Any time later, too: copied again, and opened as visitors see it.
	const again = (await page.reload())!;
	expect(again.headers()['cache-control']).toBe('private, no-store');
	await page.evaluate(() => navigator.clipboard.writeText(''));
	await item.getByRole('button', { name: /^Copy link/ }).click();
	await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toBe(url);
	const opening = context.waitForEvent('page');
	await item.getByRole('link', { name: /^Preview: New year, created on / }).click();
	const preview = await opening;
	await expect(preview.getByRole('heading', { name: 'Kim’s games', level: 1 })).toBeVisible();
	expect(preview.url()).toBe(url);
	expect(await preview.evaluate(() => [document.referrer, window.opener])).toEqual(['', null]);
	await preview.close();

	// Not in what the browser keeps either: the draft that survives a lost answer has only what was typed.
	await page.route('**/more/share?/create', (route) => route.abort());
	await page.getByLabel('Who is the link for?').fill('Typed');
	await page.getByRole('button', { name: 'Create link' }).click();
	await expect(page.getByRole('main').getByRole('alert')).toBeVisible();
	const kept = await page.evaluate(() => JSON.stringify([{ ...sessionStorage }, { ...localStorage }]));
	expect(kept).toContain('Typed');
	expect(kept).not.toContain(token);
	await page.unroute('**/more/share?/create');

	// On no other page of the owner.
	await page.goto('/games');
	expect(await page.content()).not.toContain(token);
	await page.goto('/more');
	expect(await page.content()).not.toContain(token);
	await expect(page.getByRole('link', { name: /Share your shelf/ })).toContainText('1 link works right now');
	expect(await (await page.request.get('/more/export/file')).text()).not.toContain(token);

	// Deleting asks, and works at once.
	await page.goto('/more/share');
	await item.getByRole('button', { name: /^Delete: New year, created on / }).click();
	await expect(item).toContainText('can no longer see your shelf');
	await item.getByRole('button', { name: 'Cancel' }).click();
	expect((await guest.page.goto(url))!.status()).toBe(200);
	await item.getByRole('button', { name: /^Delete/ }).click();
	await item.getByRole('button', { name: 'Yes, delete' }).click();
	await expect(toast(page, 'Link deleted. It no longer works.')).toBeVisible();
	await expect(page.getByRole('heading', { name: 'Your links' })).toBeFocused();
	expect((await guest.page.goto(url))!.status()).toBe(404);
	await expect(guest.page.getByRole('heading', { name: 'No longer available' })).toBeVisible();
	await guest.context.close();
	expect(await readFile('.e2e-data/server.log', 'utf8')).not.toContain(token);
});

test('a new link comes to the top of the list, into view, with everything to pass it on', async ({ page }) => {
	const user = freshUser('share');
	linkFor(user, { note: 'Older' });
	linkFor(user, { note: 'Newer' });
	await signInAs(page.context(), user);
	await page.setViewportSize({ width: 320, height: 640 });
	await page.goto('/more/share');
	await page.getByRole('button', { name: 'Create link' }).click();
	const titles = page.getByRole('main').getByRole('heading', { level: 3 });
	await expect(titles).toHaveText(['Link without a note', 'Newer', 'Older']);
	await expect(titles.first()).toBeFocused();
	await expect(titles.first()).toBeInViewport({ ratio: 1 });
	// Neither below the edge nor behind the message at the bottom.
	const [copy, message] = [entry(page, 'Link without a note').getByRole('button', { name: /^Copy link/ }), toast(page, 'Link created.')];
	const [button, over] = [(await copy.boundingBox())!, (await message.boundingBox())!];
	expect(button.y + button.height).toBeLessThanOrEqual(over.y);

	// Nobody chose a name for visitors, so there is nothing about it.
	await expect(page.getByText('Title for visitors')).toHaveCount(0);
	await expect(titles.locator('.dot')).toHaveCount(0);

	// While one asks whether to delete it, there is nothing else to press by mistake; the others stay as they are.
	await entry(page, 'Newer').getByRole('button', { name: /^Delete/ }).click();
	await expect(entry(page, 'Newer').getByRole('button')).toHaveText(['Cancel', 'Yes, delete']);
	await expect(entry(page, 'Older').getByRole('button', { name: /^Copy link/ })).toBeVisible();
});

test('links without a note from the same day can be told apart, by eye and by name', async ({ page }) => {
	const user = freshUser('share');
	for (const minute of ['00', '07']) linkFor(user, { lifetime: 'none', now: new Date(`2026-12-20T12:${minute}:00Z`) });
	linkFor(user, { note: 'Kim', now: new Date() });
	await signInAs(page.context(), user);
	await page.goto('/more/share');
	const titles = page.getByRole('main').getByRole('heading', { level: 3 });
	const names = ['Kim', 'Link without a note, created on 20 Dec 2026, 13:07', 'Link without a note, created on 20 Dec 2026, 13:00'];
	for (const [index, name] of names.entries()) await expect(titles.nth(index)).toHaveAccessibleName(name);
	await expect(page.getByText('Created on 20 Dec 2026, 13:07', { exact: true })).toBeVisible();
	await expect(entry(page, 'Kim')).not.toContainText(/\d\d:\d\d/);
	for (const [role, action] of [['button', 'Copy link'], ['link', 'Preview'], ['button', 'Delete']] as const) {
		await expect(page.getByRole(role, { name: `${action}: Link without a note, created on 20 Dec 2026, 13:07`, exact: true })).toHaveCount(1);
	}
});

test('both names and both dates of a link are in one line each, and wrap only between the two', async ({ page }) => {
	const user = freshUser('share');
	linkFor(user, { note: 'Reading group on the second floor of the old town library', shownName: 'Everybody in the house by the river' });
	linkFor(user, { note: 'New year', shownName: 'Kim', lifetime: 'none' });
	await signInAs(page.context(), user);
	await page.goto('/more/share');
	await page.evaluate(() => document.fonts.ready);
	/** Of both pairs of a link: is the second part beside the first, does a part break, and can its dot be seen? */
	const look = (name: string) =>
		entry(page, name).locator('.pair').evaluateAll((pairs) =>
			pairs.map((pair) => {
				const [first, second] = [...pair.children].map((part) => part.getBoundingClientRect());
				const dot = pair.querySelector('.dot')!.getBoundingClientRect();
				const line = parseFloat(getComputedStyle(pair).lineHeight);
				return {
					beside: second.top < first.bottom - 1,
					broken: [first, second].some(({ height }) => height > 1.5 * line),
					dot: dot.right > pair.getBoundingClientRect().left + 1
				};
			})
		);
	const one = { beside: true, broken: false, dot: true };
	await page.setViewportSize({ width: 1280, height: 800 });
	expect(await look('New year')).toEqual([one, one]);
	await page.setViewportSize({ width: 390, height: 800 });
	expect(await look('New year')).toEqual([one, one]);
	// Too long for one line: the second part starts a new one, without a dot in front of it.
	await page.setViewportSize({ width: 320, height: 800 });
	expect(await look('Reading group')).toEqual([{ beside: false, broken: true, dot: false }, { beside: false, broken: false, dot: false }]);
	await page.evaluate(() => (document.documentElement.style.fontSize = '200%'));
	for (const pair of [...(await look('New year')), ...(await look('Reading group'))]) expect(pair.dot).toBe(pair.beside);
	// Not even then does a date break.
	for (const date of await page.getByRole('main').locator('li p span').filter({ hasText: /\d{4}$/ }).all()) {
		expect(await date.textContent()).toMatch(/\d+\u00a0\w+\u00a0\d{4}\s*$/);
	}
	await expect(entry(page, 'New year').locator('.dot').first()).toHaveAttribute('aria-hidden', 'true');
	const said = await entry(page, 'New year').ariaSnapshot();
	expect(said).toContain('Title for visitors: Kim’s games');
	expect(said).not.toContain('·');
});

test('the sharing of the system gets the link; without it there is only copying', async ({ page }) => {
	await page.addInitScript(() => {
		Object.assign(window, { shared: [], refuse: '' });
		Object.defineProperty(navigator, 'share', {
			configurable: true,
			value: async (data: unknown) => {
				const { shared, refuse } = window as unknown as { shared: unknown[]; refuse: string };
				if (refuse) throw new DOMException('no', refuse);
				shared.push(data);
			}
		});
	});
	const refuse = (name: string) => page.evaluate((value) => Object.assign(window, { refuse: value }), name);
	await owner(page);
	await page.getByLabel('Which name should be at the top?').fill('Kim');
	await page.getByRole('button', { name: 'Create link' }).click();
	await expect(addresses(page)).toHaveCount(1);
	await page.getByRole('button', { name: 'Create link' }).click();
	await expect(addresses(page)).toHaveCount(2);
	const [newer, older] = await addresses(page).allTextContents();
	const share = page.getByRole('button', { name: /^Share: Link without a note, created on .+, [\d:]+$/ });
	await refuse('NotAllowedError');
	await share.first().click();
	await expect(toast(page, 'Sharing didn’t work. Copy the link instead.')).toBeVisible();
	await page.getByRole('button', { name: 'Dismiss message' }).click();
	// Closing the choice of apps is no failure.
	await refuse('AbortError');
	await share.first().click();
	await expect(toast(page, 'Sharing didn’t work.')).toHaveCount(0);

	// Each button shares its own link, as often as you like.
	await refuse('');
	await share.last().click();
	await share.first().click();
	await share.last().click();
	const kims = { url: older, title: 'Kim’s games' };
	expect(await page.evaluate(() => (window as unknown as { shared: unknown[] }).shared)).toEqual([
		kims,
		{ url: newer, title: 'A shelf of games' },
		kims
	]);

	await page.addInitScript(() => Object.defineProperty(navigator, 'share', { value: undefined }));
	await page.reload();
	await expect(page.getByRole('button', { name: /^Copy link/ })).toHaveCount(2);
	await expect(share).toHaveCount(0);
});

test('a form sent without JavaScript creates a link, too; a key cannot', async ({ page, browser }) => {
	const user = await owner(page);
	const plain = await browser.newContext({ baseURL: app, javaScriptEnabled: false });
	await signInAs(plain, user);
	const old = await plain.newPage();
	await old.goto('/more/share');
	await old.getByLabel('Who is the link for?').fill('Sent plainly');
	await old.getByRole('button', { name: 'Create link' }).click();
	await expect(entry(old, 'Sent plainly').locator('code')).toHaveText(/\/s\/[\w-]{43}$/);
	expect(old.url()).toMatch(/\/more\/share#link-\d+$/);
	// Loading the page again sends nothing.
	await old.reload();
	await expect(old.locator('code')).toHaveCount(1);

	// What is wrong is said at its field, and nothing that was entered is lost.
	const note = old.getByLabel('Who is the link for?');
	await note.evaluate((field) => field.removeAttribute('maxlength'));
	await note.fill('n'.repeat(61));
	await old.getByLabel('Which name should be at the top?').fill('Kim');
	await old.getByRole('radio', { name: 'No end' }).check();
	await old.getByRole('button', { name: 'Create link' }).click();
	await expect(note).toHaveAttribute('aria-invalid', 'true');
	await expect(note).toHaveAccessibleDescription(/60/);
	await expect(note).toHaveValue('n'.repeat(61));
	await expect(old.getByLabel('Which name should be at the top?')).toHaveValue('Kim');
	await expect(old.getByRole('radio', { name: 'No end' })).toBeChecked();
	await expect(old.locator('code')).toHaveCount(1);
	await plain.close();
	// A key can read and change everything, but not make it public: there is no such address.
	const key = keyFor(user);
	for (const path of ['/links', '/share', '/share-links']) {
		const { status } = await fetch(`${app}/api/v1${path}`, { method: 'POST', headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' }, body: '{}' });
		expect(status).toBe(404);
	}
});

test('an expired link disappears by itself; one that ends today does not', async ({ page }) => {
	// In the middle of the day, so that neither midnight nor a change of the clocks moves it to another one.
	const noon = (days: number) => new Date(`${daysAgo(days)}T12:00:00Z`);
	// The second link works until midnight, so this has to happen on one day.
	await onOneDay(async () => {
		const user = freshUser('share');
		const path = linkFor(user, { note: 'Holiday', lifetime: '7', now: noon(7) });
		linkFor(user, { note: 'Last day', lifetime: '7', now: noon(6) });
		// Making the second one has deleted nothing yet: it was made a day before today.
		const stored = () => withDb((db) => db.prepare('SELECT COUNT(*) FROM share_links WHERE token = ?').pluck().get(path.slice(3)));
		expect(stored()).toBe(1);
		expect((await page.request.get(path)).status()).toBe(404);
		expect(stored()).toBe(1);
		await signInAs(page.context(), user);
		await page.goto('/more');
		await expect(page.getByRole('link', { name: /Share your shelf/ })).toContainText('1 link works right now');
		expect(stored()).toBe(0);
		await page.goto('/more/share');
		await expect(page.getByRole('main').getByRole('heading', { level: 3 })).toHaveText(['Last day']);
		expect(await page.content()).not.toContain(path.slice(3));
	});

	// The choice of the time says so beforehand.
	await expect(page.getByText(/^Until .+\. After that the link disappears by itself\. You can delete it sooner at any time\.$/)).toBeVisible();
	await page.getByRole('radio', { name: 'No end' }).check();
	await expect(page.getByText('Until you delete it.')).toBeVisible();
	await expect(page.getByText('disappears by itself')).toHaveCount(0);
});

test.describe('the buttons of a link', () => {
	const NAMES = ['Share', 'Copy link', 'Preview', 'Delete'];

	/** The list on a phone or computer whose system can share, with one link. */
	async function list(page: Page) {
		await page.addInitScript(() => Object.defineProperty(navigator, 'share', { configurable: true, value: async () => {} }));
		const user = freshUser('share');
		linkFor(user, { note: 'Kim' });
		await signInAs(page.context(), user);
		await page.goto('/more/share');
		const buttons = entry(page, 'Kim').locator('[title]');
		await expect(buttons).toHaveCount(4);
		return buttons;
	}

	test('are icons in one row, small to look at and large enough to tap', async ({ page }) => {
		const buttons = await list(page);
		for (const [index, name] of NAMES.entries()) {
			await expect(buttons.nth(index)).toHaveAttribute('title', name);
			await expect(buttons.nth(index)).toHaveAccessibleName(new RegExp(`^${name}: Kim, created on `));
			await expect(buttons.nth(index)).toHaveText('');
		}
		for (const [width, text] of [[320, '100%'], [320, '200%'], [1280, '100%']] as const) {
			await page.setViewportSize({ width, height: 800 });
			await page.evaluate((size) => (document.documentElement.style.fontSize = size), text);
			const boxes = await buttons.evaluateAll((all) =>
				all.map((button) => {
					const { x, y, width, height, right } = button.getBoundingClientRect();
					return { x, y, width, height, right, seen: button.querySelector('span')!.getBoundingClientRect().height };
				})
			);
			for (const box of boxes) {
				expect(box.y).toBe(boxes[0].y);
				expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
				expect(box.seen).toBeLessThan(40);
			}
			const gaps = boxes.slice(1).map((box, index) => box.x - boxes[index].right);
			expect(gaps).toEqual([0, 0, 16]);
			expect(boxes[3].right).toBeLessThanOrEqual(width);
		}
	});

	test('show the keyboard where it is, and stay visible in the colours of the system', async ({ page }) => {
		const buttons = await list(page);
		await page.emulateMedia({ forcedColors: 'active' });
		await entry(page, 'Kim').getByRole('heading').focus();
		for (let index = 0; index < 4; index += 1) {
			await page.keyboard.press('Tab');
			await expect(buttons.nth(index)).toBeFocused();
			await expect(buttons.nth(index)).toHaveCSS('outline-style', 'solid');
			await expect(buttons.nth(index)).toHaveCSS('outline-width', '3px');
			const [line, edge, behind] = await buttons.nth(index).evaluate((button) => [
				getComputedStyle(button.querySelector('path')!).stroke,
				getComputedStyle(button.querySelector('span')!).borderTopColor,
				getComputedStyle(document.body).backgroundColor
			]);
			expect(line).not.toBe(behind);
			expect(edge).not.toBe(behind);
			expect(edge).not.toBe('rgba(0, 0, 0, 0)');
		}
	});

	test('confirm copying with a check mark for a moment; if it fails, the address can be selected', async ({ page }) => {
		const buttons = await list(page);
		const icon = buttons.nth(1).locator('path');
		const before = (await icon.getAttribute('d'))!;
		await page.evaluate(() => {
			Object.defineProperty(navigator, 'clipboard', {
				configurable: true,
				value: { writeText: async () => { if ((window as { refuse?: boolean }).refuse) throw new Error('no'); } }
			});
		});
		await buttons.nth(1).click();
		await expect(icon).not.toHaveAttribute('d', before);
		await expect(toast(page, 'Copied.')).toBeVisible();
		await expect(buttons.nth(1)).toHaveAccessibleName(/^Copy link: Kim/);
		await expect(icon).toHaveAttribute('d', before);

		await page.evaluate(() => Object.assign(window, { refuse: true }));
		await buttons.nth(1).click();
		await expect(toast(page, 'Copying didn’t work. Select the text and copy it yourself.')).toBeVisible();
		await expect(icon).toHaveAttribute('d', before);
		const address = entry(page, 'Kim').locator('code');
		await address.click();
		expect(await page.evaluate(() => getSelection()!.toString())).toBe(await address.textContent());
	});
});

test('visitors see the shelf and nothing private, without a cookie', async ({ browser, page }) => {
	const { user } = await shelf();
	const path = linkFor(user, { note: 'SecretLinkNote', shownName: 'Kim' });
	const guest = await visitor(browser);
	const response = (await guest.page.goto(path))!;
	expect(response.status()).toBe(200);
	expect(response.headers()).toMatchObject(HEADERS);
	const main = guest.page.getByRole('main');
	await expect(guest.page.getByRole('heading', { level: 1 })).toHaveText('Kim’s games');
	await expect(main.getByText('3 games, sorted by playing time')).toBeVisible();
	await expect(guest.page.getByRole('heading', { level: 2 })).toHaveText(['Up to 30 min', '30 to 60 min', 'Over 1 hour']);
	await expect(main).toContainText('2–4 players, 30–45 min');

	// Nothing leads anywhere, except to the source of the app.
	await expect(guest.page.getByRole('navigation')).toHaveCount(0);
	await expect(guest.page.getByRole('link')).toHaveText(['Source code']);
	await expect(guest.page.getByRole('button', { name: /What shall we play/ })).toHaveCount(0);
	await expect(guest.page.getByRole('button', { name: /Only at|SecretPlace/ })).toHaveCount(0);
	for (const [name, content] of [['robots', 'noindex, nofollow'], ['referrer', 'no-referrer']]) {
		await expect(guest.page.locator(`meta[name=${name}]`)).toHaveAttribute('content', content);
	}
	expect(await guest.context.cookies()).toEqual([]);

	const data = await guest.context.request.get(`${path}/__data.json`);
	expect(data.headers()).toMatchObject(HEADERS);
	for (const text of [await response.text(), await data.text()]) {
		expect(text).toContain('Azul');
		expect(text).not.toMatch(/secret/i);
		expect(text).not.toContain(user);
		for (const field of ['location', 'note', 'tags":', 'categories":', 'archived', 'playedBefore', 'explainer', 'expansion', 'account', 'owner']) {
			expect(text.toLowerCase()).not.toContain(`"${field.toLowerCase()}`);
		}
	}

	// The same address, spelled in another way, is under the same protection.
	const spelled = await guest.context.request.get(path.replace('/s/', '/%73/'), { maxRedirects: 0 });
	expect(spelled.status()).toBe(200);
	expect(spelled.headers()).toMatchObject(HEADERS);

	// Whoever is signed in, even the owner with another language, sees the same and stays signed in.
	await signInAs(page.context(), user);
	await page.goto('/more');
	withDb((db) => db.prepare("UPDATE accounts SET language = 'de' WHERE sub = ?").run(`${user}-${process.pid}`));
	const signedIn = await page.request.get(path);
	expect(await signedIn.text()).toBe(await (await guest.context.request.get(path)).text());
	expect(signedIn.headers()['set-cookie']).toBeUndefined();
	expect((await page.request.get('/more', { maxRedirects: 0 })).status()).toBe(200);
	await guest.context.close();
});

test('visitors can search and filter as the owner can, also in the slim row', async ({ browser }) => {
	const { user, key } = await shelf();
	const place = await newLocation(key);
	for (let index = 0; index < 12; index += 1) await newGame(key, place, { title: `Filler ${index}`, minPlayers: 6, maxPlayers: 8, maxMinutes: 200 });
	const { context, page } = await visitor(browser, { viewport: { width: 390, height: 800 } });
	const requests: string[] = [];
	await page.goto(linkFor(user));
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('A shelf of games');
	page.on('request', (request) => void requests.push(request.url()));
	const tiles = page.getByRole('main').locator('section b');
	await page.getByRole('radio', { name: '2', exact: true }).check();
	await expect(tiles).toHaveText(['Dominion', 'Azul', 'Wingspan']);
	await expect(page.getByText('Best with two')).toBeVisible();
	await expect(page.getByText('3 matches')).toBeVisible();
	await page.getByRole('radio', { name: '1 hr' }).check();
	await expect(tiles).toHaveText(['Dominion', 'Azul']);
	await expect(page).toHaveURL(/\?players=2&minutes=60$/);
	await page.reload();
	await expect(tiles).toHaveText(['Dominion', 'Azul']);

	const search = page.getByRole('searchbox', { name: 'Search' });
	await search.fill('wingspan');
	// The filters hide it; there is nothing to add for visitors.
	await expect(page.getByRole('heading', { name: 'Hidden by the filters' })).toBeVisible();
	await expect(page.getByRole('link')).toHaveText(['Source code']);
	await page.getByRole('button', { name: 'Reset filters' }).click();
	await expect(tiles).toHaveText(['Wingspan']);
	await expect(page.getByRole('heading', { level: 1 })).toBeFocused();
	await search.fill('azzul');
	await expect(page.getByText('No exact match for “azzul”.')).toBeVisible();
	await expect(tiles).toHaveText(['Azul']);
	await expect(page.getByRole('link')).toHaveText(['Source code']);
	await search.fill('qqqq');
	await expect(page.getByRole('heading', { name: 'No game fits' })).toBeVisible();
	await page.getByRole('button', { name: 'Reset filters' }).click();
	await expect(tiles).toHaveCount(15);

	const slim = page.getByRole('search').getByRole('combobox', { name: 'How many players?' });
	await expect(slim).toHaveCount(0);
	for (const width of [390, 1280]) {
		await page.setViewportSize({ width, height: 500 });
		await page.evaluate(() => scrollTo(0, 700));
		await expect(slim).toBeInViewport();
	}
	await slim.selectOption('4 players');
	await expect(tiles).toHaveText(['Dominion', 'Azul', 'Wingspan']);
	// Filtering happens in the browser: apart from the reload above, the server hears nothing of it.
	expect(requests.filter((url) => url.includes('__data.json'))).toEqual([]);
	await context.close();
});

test('a link works with slashes at its end, too, pictures and filters included', async ({ browser, page }) => {
	const { user, azul } = await shelf();
	await signInAs(page.context(), user);
	const uploaded = await page.request.post(`/games/${azul}/image`, {
		headers: { origin: app, accept: 'application/json', 'content-type': 'application/octet-stream' },
		data: Buffer.from(await picture('jpeg', 600, 800))
	});
	const { imageId } = await uploaded.json();
	const path = linkFor(user, { shownName: 'Kim' });
	const guest = await visitor(browser);
	const failed: string[] = [];
	guest.page.on('response', (response) => void (response.status() >= 400 && failed.push(response.url())));
	guest.page.on('pageerror', (problem) => void failed.push(problem.message));
	for (const end of ['/', '//']) {
		const loaded = guest.page.waitForResponse((response) => response.url().includes('/pictures/'));
		const response = (await guest.page.goto(path + end))!;
		expect(response.status()).toBe(200);
		expect(response.headers()).toMatchObject(HEADERS);
		await expect(guest.page.getByRole('heading', { level: 1 })).toHaveText('Kim’s games');
		expect(new URL((await loaded).url()).pathname).toBe(`${path}/pictures/${imageId}`);
		expect((await loaded).status()).toBe(200);
		// The styles and the scripts have arrived: the filter works, and so does loading the page with it.
		const tiles = guest.page.getByRole('main').locator('section b');
		await guest.page.getByRole('searchbox', { name: 'Search' }).fill('wing');
		await expect(tiles).toHaveText(['Wingspan']);
		await expect(guest.page).toHaveURL(`${path}${end}?q=wing`);
		await guest.page.reload();
		await expect(tiles).toHaveText(['Wingspan']);
	}
	expect(failed).toEqual([]);
	for (const wrong of [`${path}/x/`, `${path}/games/`, `${path.slice(0, -1)}/`]) {
		expect((await guest.context.request.get(wrong)).status(), wrong).toBe(404);
	}
	await guest.context.close();
});

test('every link that does not work gives the same page, whatever the reason', async ({ request, page }) => {
	const { user, azul, archived } = await shelf();
	const [works, deleted] = [linkFor(user), linkFor(user)];
	const expired = linkFor(user, { shownName: 'Kim', lifetime: '7', now: new Date('2026-01-01T12:00:00Z') });
	expect(withDb((db) => db.prepare('DELETE FROM share_links WHERE token = ?').run(deleted.slice(3)).changes)).toBe(1);
	const links = {
		deleted,
		expired,
		unknown: `/s/${'A'.repeat(43)}`,
		short: works.slice(0, -1),
		long: `${works}x`,
		'with a full stop': `${works}.`,
		word: '/s/x',
		'not decodable': '/s/%zz',
		'beyond ASCII': '/s/%C3%BC'
	};
	const answer = async (get: APIRequestContext, path: string, language: string) => {
		const response = await get.get(path, { headers: { 'accept-language': language }, maxRedirects: 0 });
		const { date, ...headers } = response.headers();
		void date;
		return { status: response.status(), headers, body: await response.text() };
	};
	expect((await answer(request, works, 'en')).status).toBe(200);
	await signInAs(page.context(), user);
	for (const language of ['en', 'de']) {
		const expected = await answer(request, links.unknown, language);
		expect(expected.status).toBe(404);
		expect(expected.headers).toMatchObject(HEADERS);
		expect(expected.body).toContain(language === 'en' ? 'No longer available' : 'Nicht mehr verfügbar');
		expect(expected.body).not.toMatch(/Kim|Azul|secret/i);
		const data = await answer(request, `${links.unknown}/__data.json`, language);
		expect(data.headers).toMatchObject(HEADERS);
		const missing = await answer(request, `${links.unknown}/pictures/${'0'.repeat(32)}`, language);
		expect(missing.status).toBe(404);
		expect(missing.headers).toMatchObject(HEADERS);
		for (const [reason, path] of Object.entries(links)) {
			for (const get of [request, page.request]) {
				expect(await answer(get, path, language), reason).toEqual(expected);
				if (path !== links['not decodable']) expect(await answer(get, `${path}/__data.json`, language), reason).toEqual(data);
				if (path !== links['not decodable']) {
					expect(await answer(get, `${path}/pictures/${'0'.repeat(32)}`, language), reason).toEqual(missing);
				}
			}
		}
		// Whatever is appended to a link that works is not a link; without a redirect, which would repeat the address.
		for (const path of ['/s', '/s/', `${works}/games`, `${works}/pictures`, `${works}/games/${azul}`, `${works}/${archived}/x`]) {
			const other = await answer(request, path, language);
			expect([other.status, other.headers['x-robots-tag'], other.headers.location], path).toEqual([404, 'noindex, nofollow', undefined]);
			expect(other.body, path).not.toMatch(/Azul|secret/i);
		}
	}
	// The expired one was still stored all the time: opening a link writes nothing.
	expect(withDb((db) => db.prepare('SELECT COUNT(*) FROM share_links WHERE token = ?').pluck().get(expired.slice(3)))).toBe(1);
	// The link is no key either.
	expect((await fetch(`${app}/api/v1/games`, { headers: { authorization: `Bearer ${works.slice(3)}` } })).status).toBe(401);
	const log = await readFile('.e2e-data/server.log', 'utf8');
	for (const path of [works, deleted, expired]) expect(log).not.toContain(path.slice(3));
});

test.describe('the page for a link that does not work', () => {
	const WINDOWS = [[320, 256], [320, 640], [390, 844], [640, 360], [768, 1024], [1280, 800], [1920, 1080], [1920, 400]] as const;
	const SENTENCE = { en: 'This link has expired', de: 'Dieser Link ist abgelaufen' };

	for (const locale of ['en', 'de'] as const) for (const colorScheme of ['light', 'dark'] as const) {
		test(`has its text above the shelf in every window: ${locale}, ${colorScheme}`, async ({ browser }) => {
			const { context, page } = await visitor(browser, { locale, colorScheme, reducedMotion: 'reduce' });
			for (const [width, height] of WINDOWS) for (const size of ['100%', '200%']) {
				const name = `${width} × ${height}, text ${size}`;
				await page.setViewportSize({ width, height });
				await page.goto('/s/wrong');
				await page.addStyleTag({ content: `html { font-size: ${size} }` });
				await page.evaluate(async () => {
					await document.fonts.ready;
					// Without motion, base.css gives every change of style a tiny transition; it is over after a moment.
					while (document.getAnimations().length) await new Promise(requestAnimationFrame);
				});
				const heading = page.getByRole('heading', { level: 1 });
				const sentence = page.getByText(SENTENCE[locale]);
				const [text, picture, whole] = await sentence.evaluate((element) => {
					// Loading the same address again brings back how far it was scrolled.
					scrollTo(0, 0);
					const svg = document.querySelector('main svg')!.getBoundingClientRect();
					const { scrollHeight, clientWidth } = document.documentElement;
					return [element.getBoundingClientRect().bottom, { top: svg.top, bottom: svg.bottom, width: svg.width }, { scrollHeight, clientWidth }] as const;
				});
				expect(text, name).toBeLessThanOrEqual(picture.top);
				expect(picture.bottom - picture.top, name).toBeGreaterThanOrEqual(110);
				// From edge to edge, and it ends with the window or, if that is too low for both, with the page.
				expect(picture.width, name).toBe(whole.clientWidth);
				if (picture.bottom <= height) expect(picture.width, name).toBe(width);
				expect(whole.scrollHeight, name).toBe(Math.max(height, Math.round(picture.bottom)));
				for (const words of [heading, sentence]) {
					await words.scrollIntoViewIfNeeded();
					// Every line of it is on top and inside the window.
					const hidden = await words.evaluate((element) => {
						const range = document.createRange();
						range.selectNodeContents(element);
						return [...range.getClientRects()].filter(({ left, right, top, bottom }) => {
							const [x, y] = [(left + right) / 2, (top + bottom) / 2];
							const seen = y < 0 || y > innerHeight || element.contains(document.elementFromPoint(x, y));
							return left < 0 || right > innerWidth || !seen;
						}).length;
					});
					expect(hidden, name).toBe(0);
				}
				expect(await page.evaluate(() => document.documentElement.scrollWidth), name).toBeLessThanOrEqual(width);
				const folder = process.env.LAYOUT_SCREENSHOTS;
				if (folder) await page.screenshot({ path: `${folder}/unavailable-${locale}-${width}x${height}-${colorScheme}${size === '200%' ? '-large-text' : ''}.png`, fullPage: height < 480 });
			}
			await context.close();
		});
	}

	test('has a meeple that looks around once, unless motion is unwanted; to screen readers there is only the text', async ({ browser }) => {
		for (const reducedMotion of ['no-preference', 'reduce'] as const) {
			const { context, page } = await visitor(browser, { reducedMotion });
			await page.goto('/s/wrong');
			const moving = await page.evaluate(() => document.getAnimations().map((animation) => animation.effect?.getComputedTiming().iterations));
			expect(moving).toEqual(reducedMotion === 'reduce' ? [] : [1]);
			await expect(page.getByRole('main')).toMatchAriaSnapshot(`
				- main:
					- heading "No longer available" [level=1]
					- paragraph: This link has expired, was deleted or is incomplete. Ask whoever sent it to you.
			`.replaceAll('\t', '  '));
			await expect(page.getByRole('img')).toHaveCount(0);
			await context.close();
		}
	});

	test('keeps the board and the meeple visible in the colours of the system', async ({ browser }) => {
		for (const colorScheme of ['light', 'dark'] as const) {
			const { context, page } = await visitor(browser, { forcedColors: 'active', colorScheme });
			await page.goto('/s/wrong');
			const [text, board, meeple] = await page.evaluate(() => [
				getComputedStyle(document.querySelector('h1')!).color,
				...['.board', '.meeple'].map((part) => getComputedStyle(document.querySelector(part)!).fill)
			]);
			expect([board, meeple]).toEqual([text, text]);
			const folder = process.env.LAYOUT_SCREENSHOTS;
			if (folder) await page.screenshot({ path: `${folder}/unavailable-system-colours-${colorScheme}.png` });
			await context.close();
		}
	});

	test('is only for that: another error behind a link keeps the simple form', async ({ request }) => {
		const missing = await (await request.get('/s/wrong')).text();
		expect(missing).toContain('shelf-row');
		// There is no form behind a link.
		const other = await request.post('/s/wrong', { headers: { origin: app, accept: 'text/html' }, form: { a: '1' } });
		expect(other.status()).toBe(405);
		expect(other.headers()).toMatchObject(HEADERS);
		expect(await other.text()).not.toContain('shelf-row');
		expect(await (await request.get('/nowhere')).text()).not.toContain('shelf-row');
	});
});

test('pictures are there for visitors as long as the link works and the game is on the shelf', async ({ browser, page }) => {
	const { user, key, azul, archived } = await shelf();
	await signInAs(page.context(), user);
	const upload = async (id: number) => {
		const response = await page.request.post(`/games/${id}/image`, {
			headers: { origin: app, accept: 'application/json', 'content-type': 'application/octet-stream' },
			data: Buffer.from(await picture('jpeg', 600, 800))
		});
		return (await response.json()).imageId as string;
	};
	const [shown, hidden] = [await upload(azul), await upload(archived)];
	const [path, second] = [linkFor(user), linkFor(user)];
	const guest = await visitor(browser);
	const loaded = guest.page.waitForResponse((response) => response.url().includes('/pictures/'));
	await guest.page.goto(path);
	const image = await loaded;
	expect(new URL(image.url()).pathname).toBe(`${path}/pictures/${shown}`);
	expect(image.status()).toBe(200);
	// Not kept anywhere, unlike the owner’s.
	expect(image.headers()).toMatchObject({ ...HEADERS, 'content-type': 'image/webp', 'x-content-type-options': 'nosniff' });
	expect(image.headers().etag).toBeUndefined();
	await expect(guest.page.locator('main img')).toHaveJSProperty('complete', true);

	const status = async (address: string) => (await guest.context.request.get(address)).status();
	expect(await status(`${path}/pictures/${hidden}`)).toBe(404);
	// Without a link the owner’s address leads to the sign-in.
	expect((await guest.context.request.get(`/games/${azul}/image?v=${shown}`, { maxRedirects: 0 })).status()).toBe(303);
	await restOk(key, 'POST', `/games/${azul}/archive`, {});
	expect(await status(`${path}/pictures/${shown}`)).toBe(404);
	await restOk(key, 'POST', `/games/${azul}/restore`, {});
	expect(await status(`${path}/pictures/${shown}`)).toBe(200);
	await page.goto('/more/share');
	await page.getByRole('button', { name: /^Delete/ }).last().click();
	await page.getByRole('button', { name: 'Yes, delete' }).click();
	await expect(toast(page, 'Link deleted.')).toBeVisible();
	expect(await status(`${path}/pictures/${shown}`)).toBe(404);
	expect(await status(`${second}/pictures/${shown}`)).toBe(200);
	await guest.context.close();
});

test('the page works without JavaScript, too', async ({ browser }) => {
	const { user } = await shelf();
	const { context, page } = await visitor(browser, { javaScriptEnabled: false });
	await page.goto(`${linkFor(user)}?q=azul`);
	await expect(page.getByRole('main').locator('section b')).toHaveText(['Azul']);
	await context.close();
});

test.describe('the page for sharing behaves like the other forms', () => {
	const question = (page: Page) => page.getByRole('dialog', { name: 'Discard your entries?' });
	const stats = (page: Page) => page.getByRole('navigation', { name: 'Sections' }).getByRole('link', { name: 'Stats' });
	/** Holds back what is sent until the function returned is called, which lets it through or makes it fail. */
	async function hold(page: Page) {
		let decide!: (fail: boolean) => void;
		const decision = new Promise<boolean>((resolve) => (decide = resolve));
		await page.route(/\/more\/share\?/, async (route) => {
			if (route.request().method() !== 'POST') return route.fallback();
			await ((await decision) ? route.abort() : route.continue()).catch(() => {});
		});
		return async (fail: boolean) => {
			decide(fail);
			await page.waitForTimeout(100);
			await page.unrouteAll({ behavior: 'wait' });
		};
	}

	test('leaving asks with entries, but not while they are being sent or after they are saved', async ({ page }) => {
		await owner(page);
		// The question comes from the page’s script.
		await visit(page, '/more/share');
		const note = page.getByLabel(/^Who is the link for/);
		const create = page.getByRole('button', { name: 'Create link' });
		await note.fill('Family');
		await stats(page).click();
		await question(page).getByRole('button', { name: 'Keep editing' }).click();
		await expect(note).toHaveValue('Family');

		// It does not work: the message is at the button, which keeps the focus.
		const fail = await hold(page);
		await create.press('Enter');
		await expect(create).toBeDisabled();
		await page.waitForTimeout(200);
		await expect(create).toBeFocused();
		await fail(true);
		await expect(page.getByRole('alert')).toContainText('Your entries are still here.');
		await expect(create).toBeFocused();

		const finish = await hold(page);
		await create.click();
		await stats(page).click();
		await expect(page).toHaveURL('/stats');
		await expect(question(page)).toHaveCount(0);
		await finish(false);
		await page.waitForTimeout(300);
		await expect(page).toHaveURL('/stats');
		await visit(page, '/more/share');
		await expect(entry(page, 'Family')).toHaveCount(1);
		await stats(page).click();
		await expect(page).toHaveURL('/stats');
	});

	test('the question before deleting stays while it is being sent, and a problem stands with its link', async ({ page }) => {
		await owner(page);
		// The question comes from the page’s script.
		await visit(page, '/more/share');
		await page.getByRole('button', { name: 'Create link' }).click();
		await expect(addresses(page)).toHaveCount(1);
		const link = page.getByRole('main').getByRole('listitem');
		const bin = link.getByRole('button', { name: /^Delete/ });
		await bin.press('Enter');
		const group = link.getByRole('group');
		await expect(group).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(group).toHaveCount(0);
		await expect(bin).toBeFocused();

		await bin.press('Enter');
		const release = await hold(page);
		const confirm = group.getByRole('button').last();
		await confirm.press('Enter');
		await expect(confirm).toBeDisabled();
		await page.keyboard.press('Escape');
		await page.waitForTimeout(200);
		await expect(confirm).toBeFocused();
		await release(true);
		await expect(link.getByRole('alert')).toBeVisible();
		await expect(confirm).toBeFocused();
		await confirm.press('Enter');
		await expect(addresses(page)).toHaveCount(0);
		await expect(page.getByRole('heading', { level: 2 }).first()).toBeFocused();
	});
});
