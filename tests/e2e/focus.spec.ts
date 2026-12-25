import { expect, test, type Locator, type Page } from '../support/test';
import { keyFor, newGame, newLocation, restOk, signInAs, unique, withDb } from '../support/api';
import { visit } from '../support/ready';
import { photo } from '../support/pictures';

// Whoever uses the keyboard or a screen reader goes on from where they are: after an action the focus is on something
// that is there and can be seen, never on nothing (`body`), from where the browser starts again at the top of the page.

const phone = { width: 390, height: 800 };
test.use({ viewport: phone });

async function account(page: Page) {
	const user = unique('focus').replace(' ', '-');
	await signInAs(page.context(), user);
	return keyFor(user);
}

const dialog = (page: Page, name?: string | RegExp) => page.getByRole('dialog', { name });
const toast = (page: Page, text: string) => page.getByRole('status').filter({ hasText: text });
const main = (page: Page) => page.getByRole('main');
/** Holds back the answer for a moment: with a very quick one the browser has not yet taken the focus off a locked button. */
const slowly = (page: Page, url: RegExp, fail = false) =>
	page.route(url, async (route) => {
		if (route.request().method() !== 'POST') return route.continue();
		await new Promise((resolve) => setTimeout(resolve, 200));
		await (fail ? route.abort() : route.continue());
	});
/** Holds back every such request until the function returned is called; then it fails or goes through. */
async function held(page: Page, url: RegExp, fail = false): Promise<() => Promise<void>> {
	let release!: () => void;
	const gate = new Promise<void>((resolve) => (release = resolve));
	await page.route(url, async (route) => {
		if (route.request().method() !== 'POST') return route.continue();
		await gate;
		await (fail ? route.abort() : route.continue()).catch(() => {});
	});
	return async () => release();
}
/** Focused and really to be seen, not only somewhere on the page. */
async function expectFocus(target: Locator) {
	await expect(target).toBeFocused();
	await expect(target).toBeInViewport({ ratio: 0.9 });
}

const plays = async (key: string, game: number, days: number[]) => {
	for (const day of days) {
		await restOk(key, 'POST', '/plays', { gameId: game, playedOn: `2026-11-${String(day).padStart(2, '0')}`, note: `Evening ${day}` }, 201);
	}
};

test.describe('after something is gone', () => {
	test('a deleted play: the focus is on the next one, and on the content after the last', async ({ page }) => {
		const key = await account(page);
		const game = await newGame(key, await newLocation(key), { title: 'Azul' });
		await plays(key, game.id, [3, 2, 1]);
		await visit(page, '/diary');
		const remove = async (note: string) => {
			await main(page).getByRole('link', { name: new RegExp(note) }).press('Enter');
			await dialog(page, 'Edit play').getByRole('button', { name: 'Delete' }).press('Enter');
			await dialog(page, 'Edit play').getByRole('button', { name: 'Yes, delete' }).press('Enter');
			await expect(toast(page, 'Play deleted.')).toBeVisible();
		};
		await remove('Evening 2');
		await expectFocus(main(page).getByRole('link', { name: /Evening 1/ }));
		await remove('Evening 1');
		await expectFocus(main(page).getByRole('link', { name: /Evening 3/ }));
		await remove('Evening 3');
		await expect(main(page)).toBeFocused();
	});

	test('a deleted location and a retired player: the focus is on the neighbour in the list', async ({ page }) => {
		const key = await account(page);
		for (const name of ['Attic', 'Basement', 'Cabin']) await newLocation(key, name);
		await visit(page, '/more/locations');
		await main(page).getByRole('link', { name: /Basement/ }).press('Enter');
		await dialog(page, 'Basement').getByRole('button', { name: 'Delete' }).press('Enter');
		await dialog(page, 'Basement').getByRole('button', { name: 'Yes, delete' }).press('Enter');
		await expect(toast(page, '“Basement” has been deleted.')).toBeVisible();
		await expectFocus(main(page).getByRole('link', { name: /Cabin/ }));

		for (const name of ['Anna', 'Ben']) await restOk(key, 'POST', '/players', { name }, 201);
		await visit(page, '/more/players');
		for (const [name, next] of [['Ben', main(page).getByRole('link', { name: /Anna/ })], ['Anna', main(page)]] as const) {
			await main(page).getByRole('link', { name: new RegExp(name) }).press('Enter');
			await dialog(page, name).getByRole('button', { name: 'Take off the list' }).press('Enter');
			await expect(toast(page, `“${name}” is no longer on the list.`)).toBeVisible();
			await expect(next).toBeFocused();
		}
	});

	test('a merged category: the focus is on the neighbour in the list', async ({ page }) => {
		const key = await account(page);
		await newGame(key, await newLocation(key), { title: 'Azul', categories: ['Aaa', 'Ccc'] });
		await visit(page, '/more/categories');
		await main(page).getByRole('link', { name: /^Aaa/ }).press('Enter');
		const sheet = dialog(page, 'Aaa');
		await sheet.getByLabel('Merge into').selectOption('Ccc');
		await sheet.getByRole('button', { name: 'Merge', exact: true }).press('Enter');
		await sheet.getByRole('button', { name: 'Yes, merge' }).press('Enter');
		await expect(toast(page, '“Aaa” has been merged into “Ccc”.')).toBeVisible();
		// One of those every account starts with.
		await expectFocus(main(page).getByRole('link', { name: /^Abstract/ }));
	});

	test('marked games: the focus stays on the button, and in the sheet when no game is left', async ({ page }) => {
		const key = await account(page);
		const home = await newLocation(key);
		for (let n = 1; n <= 6; n++) await newGame(key, home, { title: `New ${n}` });
		await slowly(page, /\/stats/);
		await visit(page, '/stats');
		const open = page.getByRole('region', { name: 'No play logged yet' });
		await open.getByRole('checkbox', { name: 'New 1' }).check();
		await open.getByRole('button', { name: 'Never played' }).press('Enter');
		await expect(toast(page, '1 game: never played')).toBeVisible();
		await expect(open.getByRole('button', { name: 'Never played' })).toBeFocused();

		// “Clear selection” takes itself away.
		await open.getByRole('checkbox', { name: 'New 2' }).check();
		await open.getByRole('button', { name: 'Clear selection' }).press('Enter');
		await expect(open.getByRole('checkbox', { name: 'New 2' })).toBeFocused();

		await newGame(key, home, { title: 'New 7' });
		await visit(page, '/stats?list=open');
		const sheet = dialog(page, 'No play logged yet');
		await sheet.getByRole('button', { name: 'Select all' }).click();
		await sheet.getByRole('button', { name: 'Never played' }).press('Enter');
		await expect(sheet.getByRole('checkbox')).toHaveCount(0);
		await expect(sheet.getByRole('button', { name: 'Close' })).toBeFocused();
	});

	test('a picture to be removed and kept after all: the focus goes from one button to the other', async ({ page }) => {
		const key = await account(page);
		const game = await newGame(key, await newLocation(key), { title: 'Azul' });
		const reply = await page.request.post(`/games/${game.id}/image`, {
			data: await photo(),
			headers: { 'content-type': 'application/octet-stream', accept: 'application/json' }
		});
		expect(reply.status()).toBe(200);
		await visit(page, `/games/${game.id}/edit`);
		await page.getByText('Picture and poster').click();
		const [remove, keep] = ['Remove picture', 'Keep picture'].map((name) => page.getByRole('button', { name }));
		await remove.press('Enter');
		await expect(keep).toBeFocused();
		await keep.press('Enter');
		await expect(remove).toBeFocused();
	});
});

test.describe('after an action that did not work', () => {
	test('the button keeps the focus, also while its answer is on the way', async ({ page }) => {
		const key = await account(page);
		await newLocation(key, 'Home');
		const id = await newLocation(key, 'Basement');
		await newGame(key, id, { title: 'Azul' });
		await slowly(page, /\?\/delete/);
		await visit(page, `/more/locations?edit=${id}`);
		const sheet = dialog(page, 'Basement');
		await sheet.getByRole('button', { name: 'Delete' }).press('Enter');
		const confirm = sheet.getByRole('button', { name: 'Yes, delete' });
		await confirm.press('Enter');
		// It still says that it cannot be pressed right now.
		await expect(confirm).toBeDisabled();
		await expect(confirm).toBeFocused();
		await expect(sheet.getByRole('alert')).toContainText('There are still games at this location.');
		await expect(confirm).toBeEnabled();
		await expect(confirm).toBeFocused();
	});

	test('without a connection the forms keep the focus on their button', async ({ page }) => {
		const key = await account(page);
		const game = await newGame(key, await newLocation(key), { title: 'Azul' });
		for (const [path, field, name] of [
			[`/games/${game.id}/edit`, 'Title', 'Save'],
			[`/games/${game.id}/expansions/new`, 'Name', 'Add expansion'],
			[`/diary/new?game=${game.id}`, 'Note', 'Log a play'],
			['/more/locations', 'New location', 'Add location']
		]) {
			await visit(page, path);
			await slowly(page, /./, true);
			await page.getByLabel(field, { exact: field !== 'Note' }).fill('Something else');
			const button = page.getByRole('button', { name, exact: true });
			await button.press('Enter');
			await expect(page.getByRole('alert')).toContainText('That didn’t work.');
			await expect(button, path).toBeFocused();
			await page.unrouteAll();
		}
	});
});

test('“Looks right” keeps the focus while its answer is on the way, and when it did not work', async ({ page }) => {
	const key = await account(page);
	const game = await newGame(key, await newLocation(key), { title: 'Azul', minPlayers: 2, estimated: ['minPlayers'] });
	await visit(page, `/games/${game.id}`);
	const release = await held(page, /confirm/, true);
	const button = dialog(page, 'Azul').getByRole('button', { name: /Looks right/ });
	await button.press('Enter');
	await expect(button).toBeDisabled();
	// The browser takes the focus off a locked button only a moment later.
	await page.waitForTimeout(200);
	await expect(button).toBeFocused();
	await release();
	await expect(toast(page, 'That didn’t work. Try again.')).toBeVisible();
	await expect(button).toBeEnabled();
	await expect(button).toBeFocused();
});

test.describe('questions', () => {
	test('while a confirmed deletion is on its way, neither Escape nor Cancel takes the question back', async ({ page }) => {
		const key = await account(page);
		await newLocation(key, 'Home');
		await newLocation(key, 'Basement');
		const release = await held(page, /\?\/delete/);
		await visit(page, '/more/locations');
		await main(page).getByRole('link', { name: /Basement/ }).press('Enter');
		const sheet = dialog(page, 'Basement');
		await sheet.getByRole('button', { name: 'Delete' }).press('Enter');
		const question = sheet.getByRole('group', { name: 'Delete “Basement”?' });
		const confirm = question.getByRole('button', { name: 'Yes, delete' });
		await confirm.press('Enter');
		await expect(confirm).toBeDisabled();
		await page.keyboard.press('Escape');
		await question.getByRole('button', { name: 'Cancel' }).click({ force: true });
		await page.waitForTimeout(200);
		await expect(question).toBeVisible();
		await release();
		await expect(toast(page, '“Basement” has been deleted.')).toBeVisible();
	});

	test('the same while categories are being merged, and the choice stays as it was sent', async ({ page }) => {
		const key = await account(page);
		await newGame(key, await newLocation(key), { title: 'Azul', categories: ['Aaa', 'Ccc'] });
		const release = await held(page, /\?\/merge/, true);
		await visit(page, '/more/categories');
		await main(page).getByRole('link', { name: /^Aaa/ }).press('Enter');
		const sheet = dialog(page, 'Aaa');
		await sheet.getByLabel('Merge into').selectOption('Ccc');
		await sheet.getByRole('button', { name: 'Merge', exact: true }).press('Enter');
		const question = sheet.getByRole('group', { name: /^Merge “Aaa” into “Ccc”/ });
		const confirm = question.getByRole('button', { name: 'Yes, merge' });
		await confirm.press('Enter');
		await expect(confirm).toBeDisabled();
		await expect(sheet.getByLabel('Merge into')).toBeDisabled();
		await page.keyboard.press('Escape');
		await page.waitForTimeout(200);
		await expect(question).toBeVisible();
		await release();
		// It did not work: now the question can be taken back.
		await expect(sheet.getByRole('alert')).toBeVisible();
		await expect(confirm).toBeFocused();
		await page.keyboard.press('Escape');
		await expect(question).toHaveCount(0);
		await expect(sheet).toBeVisible();
	});

	test('a question before deleting belongs to its buttons, and Escape takes it back, not the sheet', async ({ page }) => {
		const key = await account(page);
		await newLocation(key, 'Home');
		await newLocation(key, 'Basement');
		await visit(page, '/more/locations');
		await main(page).getByRole('link', { name: /Basement/ }).press('Enter');
		const sheet = dialog(page, 'Basement');
		const remove = sheet.getByRole('button', { name: 'Delete' });
		await remove.press('Enter');
		const question = sheet.getByRole('group', { name: 'Delete “Basement”?' });
		await expect(question.getByRole('button', { name: 'Cancel' })).toBeFocused();
		await expect(question.getByRole('button', { name: 'Yes, delete' })).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(question).toHaveCount(0);
		await expect(sheet).toBeVisible();
		await expect(remove).toBeFocused();
		// Without a question Escape closes the sheet as before.
		await page.keyboard.press('Escape');
		await expect(page.getByRole('dialog')).toHaveCount(0);
	});

	test('the same for rotating a key', async ({ page }) => {
		await account(page);
		await visit(page, '/more/access');
		const rotate = page.getByRole('button', { name: 'Rotate: Browser test' });
		await rotate.press('Enter');
		const question = page.getByRole('group', { name: 'Replace “Browser test” with a new key?' });
		await expect(question.getByLabel('How long should it work?')).toBeFocused();
		await page.keyboard.press('Escape');
		await expect(question).toHaveCount(0);
		await expect(rotate).toBeFocused();
	});

	test('a new key is announced as what it is', async ({ page }) => {
		await account(page);
		await visit(page, '/more/access');
		await page.getByLabel('What is the key for?').fill('Kitchen');
		await page.getByRole('button', { name: 'Create key', exact: true }).press('Enter');
		await expect(page.getByRole('group', { name: 'Your new key “Kitchen”' })).toBeFocused();
	});
});

test.describe('on the way back', () => {
	for (const width of [390, 1280]) {
		test(`the collection is where it was left with the navigation, ${width} px`, async ({ page }) => {
			const key = await account(page);
			const home = await newLocation(key);
			for (let n = 1; n <= 40; n++) await newGame(key, home, { title: `Game ${n}`, minPlayers: 1, maxPlayers: 4 });
			await page.setViewportSize({ width, height: 800 });
			await visit(page, '/games');
			for (const name of ['Diary', 'Stats', 'My stuff']) {
				await page.evaluate(() => scrollTo(0, 1200));
				const before = await page.evaluate(() => scrollY);
				expect(before).toBeGreaterThan(400);
				// Like a hand: `click` would scroll the page before it presses.
				const box = (await page.getByRole('navigation', { name: 'Sections' }).getByRole('link', { name }).boundingBox())!;
				await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
				await expect(page).not.toHaveURL('/games');
				await page.goBack();
				await expect(page).toHaveURL('/games');
				await page.waitForTimeout(200);
				expect(await page.evaluate(() => scrollY), name).toBe(before);
				await expect(page.getByRole('button', { name: /What shall we play\?/ })).not.toBeFocused();
			}
		});
	}

	test('a game linked twice on a page leads back to the link that was pressed, without moving the page', async ({ page }) => {
		const key = await account(page);
		const home = await newLocation(key);
		for (let n = 1; n <= 5; n++) {
			const game = await newGame(key, home, { title: `Game ${n}` });
			await restOk(key, 'POST', '/plays', { gameId: game.id, playedOn: `2026-0${n}-01` }, 201);
		}
		await visit(page, '/stats');
		const links = main(page).getByRole('link', { name: /Game 1/ });
		expect(await links.count()).toBeGreaterThan(1);
		await links.last().evaluate((link) => link.scrollIntoView({ block: 'center' }));
		const before = await page.evaluate(() => scrollY);
		await links.last().press('Enter');
		await expect(dialog(page, 'Game 1')).toBeVisible();
		await page.goBack();
		await expect(page).toHaveURL('/stats');
		await expectFocus(links.last());
		expect(await page.evaluate(() => scrollY)).toBe(before);
	});

	test('saving a play stays at its place in the diary', async ({ page }) => {
		const key = await account(page);
		const game = await newGame(key, await newLocation(key), { title: 'Azul' });
		await plays(key, game.id, Array.from({ length: 25 }, (_, n) => n + 1));
		await visit(page, '/diary');
		const row = main(page).getByRole('link', { name: /Evening 5$/ });
		await row.scrollIntoViewIfNeeded();
		const before = await page.evaluate(() => scrollY);
		expect(before).toBeGreaterThan(300);
		await row.press('Enter');
		await dialog(page, 'Edit play').getByLabel('Note').fill('Evening five');
		await dialog(page, 'Edit play').getByRole('button', { name: 'Save' }).press('Enter');
		await expect(toast(page, 'Saved.')).toBeVisible();
		await expectFocus(main(page).getByRole('link', { name: /Evening five/ }));
		expect(Math.abs((await page.evaluate(() => scrollY)) - before)).toBeLessThan(100);

		// A new date puts it elsewhere in the list: the focus goes along.
		await main(page).getByRole('link', { name: /Evening five/ }).press('Enter');
		await dialog(page, 'Edit play').getByLabel('Date').fill('2026-10-01');
		await dialog(page, 'Edit play').getByRole('button', { name: 'Save' }).press('Enter');
		await expect(page.getByRole('dialog')).toHaveCount(0);
		await expectFocus(main(page).getByRole('link', { name: /Evening five/ }));
	});

	test('logging a play from further down in the diary does not jump to the top', async ({ page }) => {
		// From 720 px the button is not in the bar that stays: only the address is opened from further down here.
		const key = await account(page);
		const game = await newGame(key, await newLocation(key), { title: 'Azul' });
		await plays(key, game.id, Array.from({ length: 25 }, (_, n) => n + 1));
		await visit(page, '/diary');
		await page.evaluate(() => scrollTo(0, 900));
		const opener = main(page).getByRole('link', { name: 'Log a play' });
		await opener.press('Enter');
		await dialog(page, 'Log a play').getByLabel('Game', { exact: true }).selectOption('Azul');
		await dialog(page, 'Log a play').getByRole('button', { name: 'Log a play' }).press('Enter');
		await expect(toast(page, 'Play logged')).toBeVisible();
		await expectFocus(opener);
		expect(await page.evaluate(() => scrollY)).toBeGreaterThan(600);
	});

	test('“Show older” shows the first of the older plays, not only focuses it', async ({ page }) => {
		const key = await account(page);
		const game = await newGame(key, await newLocation(key), { title: 'Azul' });
		// The 101st begins a month, so that a heading and a calendar come before it.
		withDb((db) => {
			const { account_id: id } = db.prepare('SELECT account_id FROM games WHERE id = ?').get(game.id) as { account_id: number };
			const insert = db.prepare("INSERT INTO plays (account_id, game_id, played_on, note) VALUES (?, ?, date('2026-12-09', ?), ?)");
			db.transaction(() => {
				for (let i = 0; i < 130; i++) insert.run(id, game.id, `-${i} days`, `No. ${i}`);
			})();
		});
		await visit(page, '/diary');
		await page.getByRole('link', { name: 'Show older' }).press('Enter');
		await expectFocus(main(page).getByRole('link', { name: /No\. 100/ }));
	});

	test('a game opened in the stats, their sheet or the archive leads back to its row', async ({ page }) => {
		const key = await account(page);
		const home = await newLocation(key);
		for (let n = 1; n <= 7; n++) {
			const game = await newGame(key, home, { title: `Game ${n}` });
			await restOk(key, 'POST', '/plays', { gameId: game.id }, 201);
			if (n === 7) await restOk(key, 'POST', `/games/${game.id}/archive`);
		}
		for (const [start, title] of [['/stats', 'Game 4'], ['/stats?list=most', 'Game 6'], ['/more/archive', 'Game 7']]) {
			for (const leave of [() => page.keyboard.press('Escape'), () => page.goBack()]) {
				await visit(page, start);
				const scope = start.includes('?') ? dialog(page) : main(page);
				const row = scope.getByRole('link', { name: new RegExp(title) }).first();
				await row.press('Enter');
				// Now it knows where it was opened from.
				await expect(dialog(page, title).getByRole('link', { name: /^Back/ })).toHaveAttribute('href', start);
				await leave();
				await expect(page).toHaveURL(start);
				await expectFocus(row);
			}
		}
	});

	test('a play opened on the page of a game leads back to its button, closed or saved', async ({ page }) => {
		const key = await account(page);
		const game = await newGame(key, await newLocation(key), { title: 'Azul' });
		await visit(page, `/games/${game.id}`);
		const log = dialog(page, 'Azul').getByRole('link', { name: 'Log a play' });
		await log.press('Enter');
		await dialog(page, 'Log a play').getByRole('button', { name: 'Close' }).press('Enter');
		await expectFocus(log);
		await log.press('Enter');
		await dialog(page, 'Log a play').getByRole('button', { name: 'Log a play' }).press('Enter');
		await expect(toast(page, 'Play logged')).toBeVisible();
		await expectFocus(log);
	});

	test('a play opened from the suggestion leads back to the collection it was asked in', async ({ page }) => {
		const key = await account(page);
		await newGame(key, await newLocation(key), { title: 'Azul', minPlayers: 1, maxPlayers: 4, maxMinutes: 45 });
		await visit(page, '/games?minutes=60');
		const ask = page.getByRole('button', { name: /What shall we play\?/ });
		await ask.press('Enter');
		await dialog(page, 'What shall we play?').getByRole('link', { name: 'Let’s play this' }).press('Enter');
		await expect(dialog(page, 'Log a play')).toBeVisible();
		await page.keyboard.press('Escape');
		await expect(page).toHaveURL('/games?minutes=60');
		await expect(page.getByRole('dialog')).toHaveCount(0);
		await expectFocus(ask);
	});
});

test('a new page starts at its heading', async ({ page }) => {
	test.slow();
	const key = await account(page);
	const game = await newGame(key, await newLocation(key), { title: 'Azul' });
	const heading = (name: string) => page.getByRole('heading', { level: 1, name, exact: true });
	const section = (name: string) => page.getByRole('navigation', { name: 'Sections' }).getByRole('link', { name });
	const follow = async (link: Locator, title: string) => {
		await link.focus();
		await page.keyboard.press('Enter');
		await expect(heading(title), title).toBeFocused();
	};
	await visit(page, '/games');
	for (const name of ['Diary', 'Stats', 'My stuff']) await follow(section(name), name);

	for (const [path, title] of [
		['/more/locations', 'Where your games are'],
		['/more/players', 'People'],
		['/more/categories', 'Categories'],
		['/more/tags', 'Tags'],
		['/more/archive', 'Archive'],
		['/more/share', 'Share your shelf'],
		['/more/access', 'Connect agent'],
		['/more/export', 'Save a copy'],
		['/more/about', 'About and licences']
	]) {
		await follow(main(page).locator(`a[href="${path}"]`), title);
		// The way back ends on the link that was used.
		await page.goBack();
		await expect(main(page).locator(`a[href="${path}"]`), path).toBeFocused();
	}

	await follow(section('Games'), 'Games');
	await follow(main(page).getByRole('link', { name: 'Add game' }).first(), 'Add game');
	await visit(page, `/games/${game.id}`);
	const sheet = dialog(page);
	for (const [link, title] of [
		[sheet.locator(`a[href="/games/${game.id}/edit"]`), 'Edit game'],
		[sheet.locator(`a[href="/games/${game.id}/expansions/new"]`), 'Add expansion']
	] as const) {
		if (title === 'Add expansion') await sheet.getByText('Expansions', { exact: true }).click();
		await follow(link, title);
		await page.goBack();
		await expect(sheet).toBeVisible();
	}
});

test('back to a page that was scrolled leaves it where it was', async ({ page }) => {
	await account(page);
	await page.setViewportSize({ width: 390, height: 400 });
	await visit(page, '/more');
	const heading = page.getByRole('heading', { level: 1, name: 'My stuff', exact: true });
	await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
	const position = await page.evaluate(() => window.scrollY);
	expect(position).toBeGreaterThan(0);
	await page.getByRole('navigation', { name: 'Sections' }).getByRole('link', { name: 'Diary' }).click();
	await expect(page.getByRole('heading', { level: 1, name: 'Diary' })).toBeFocused();
	await page.goBack();
	await expect(heading).toBeVisible();
	await expect.poll(() => page.evaluate(() => window.scrollY)).toBe(position);
	await expect(heading).not.toBeFocused();
});

test('the current section pressed again and a page that is missing start at their heading', async ({ page }) => {
	await account(page);
	const heading = (name: string) => page.getByRole('heading', { level: 1, name, exact: true });
	const stats = page.getByRole('navigation', { name: 'Sections' }).getByRole('link', { name: 'Stats' });
	await visit(page, '/stats');
	await stats.focus();
	await page.keyboard.press('Enter');
	await expect(heading('Stats')).toBeFocused();

	// A link to a game that is gone, followed within the app.
	await page.getByRole('main').evaluate((main) => {
		const link = Object.assign(document.createElement('a'), { href: '/games/999999' });
		main.append(link);
		link.click();
	});
	// By name: until it is there, the heading of the page before still has the focus.
	await expect(heading('This page doesn’t exist')).toBeFocused();
});
