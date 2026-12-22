import { photo } from '../support/pictures';
import { brokenWords, splitWords } from '../support/words';
import { expect, test, type Page } from '../support/test';
import { app, keyFor, newGame, newLocation, restOk, signInAs, unique, withDb } from '../support/api';

// Every test has an account of its own (games-*); other files run in parallel on the same database.
async function account(page: Page) {
	const user = unique('games').replace(' ', '-');
	await signInAs(page.context(), user);
	return keyFor(user);
}

const phone = { width: 390, height: 800 };
const desktop = { width: 1280, height: 800 };

const shelf = (page: Page, name: string) => page.getByRole('region', { name });
const titles = (page: Page, name: string) => shelf(page, name).getByRole('link').locator('b');
/** The games of a section, without the tile for adding one that ends the last section. */
const gameTiles = (page: Page, name: string) => shelf(page, name).locator('a[id^="game-"]');
const choose = (page: Page, group: string, option: string) =>
	page.getByRole('group', { name: group }).getByText(option, { exact: true }).click();
/** The open game: a full page on top of the collection. */
const detail = (page: Page) => page.getByRole('dialog');
/** Opens (or closes) a part of the page of a game. */
const part = (page: Page, title: string) => detail(page).getByRole('heading', { level: 3, name: title }).click();
const toEdit = (page: Page) => detail(page).getByRole('link', { name: 'Edit', exact: true }).click();
const close = (page: Page) => detail(page).getByRole('link', { name: 'Back', exact: true }).click();
/** Before the page is ready, it forgets what was typed into the search. */
const ready = (page: Page) => page.waitForFunction(() => window.earlySubmits === undefined);
const toast = (page: Page, text: string) => page.getByRole('status').filter({ hasText: text });

test('empty collection: first a location, then the first game', async ({ page }) => {
	await account(page);
	await page.goto('/games');
	await expect(page.getByRole('link', { name: 'Add game' })).toHaveCount(0);
	await page.getByRole('button', { name: 'Add location' }).click();
	await expect(page.getByText('Enter a name.')).toBeVisible();
	await page.getByLabel('Name of the location').fill('Home');
	await page.getByRole('button', { name: 'Add location' }).click();

	await page.getByRole('link', { name: 'Add game' }).click();
	await expect(page).toHaveURL('/games/new');
	await page.getByLabel('Title').fill('Azul');
	await page.getByRole('button', { name: 'Add game' }).click();
	await expect(page).toHaveURL(/\/games\/\d+$/);
	await expect(toast(page, '“Azul” is now on the shelf.')).toBeVisible();
	await expect(titles(page, 'Missing details')).toHaveText(['Azul']);
	await expect(detail(page)).toContainText('unknown');
	await expect(detail(page)).not.toContainText(/\bnull\b|\b0\b/);
});

test('scrolling past the filters leaves a slim row with players and time, over the games and only once', async ({ page }) => {
	const key = await account(page);
	const home = await newLocation(key, 'Home');
	for (let n = 1; n <= 30; n++) await newGame(key, home, { title: `Game ${String(n).padStart(2, '0')}`, minPlayers: 1, maxPlayers: 6 });
	const players = page.getByRole('combobox', { name: 'How many players?' });
	const minutes = page.getByRole('combobox', { name: 'How much time do you have?' });
	for (const size of [phone, desktop]) {
		await page.setViewportSize(size);
		await page.goto('/games');
		await expect(page.getByRole('group', { name: 'How many players?' })).toBeVisible();
		await expect(players).toHaveCount(0);
		const height = await page.evaluate(() => document.documentElement.scrollHeight);

		await page.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight));
		await expect(players).toBeVisible();
		await expect(minutes).toBeVisible();
		// The full filters are out of reach now: only one version at a time.
		await expect(page.locator('search[inert]')).toHaveCount(1);
		// It lies over the games: the page does not become taller, and the row sits right below the bars.
		expect(await page.evaluate(() => document.documentElement.scrollHeight)).toBe(height);
		const box = (await players.boundingBox())!;
		expect(box.y).toBeGreaterThanOrEqual(0);
		expect(box.y).toBeLessThan(160);

		// Focusing a field must not move the page: the row lies where the bars would otherwise ask for more room.
		const before = await page.evaluate(() => window.scrollY);
		await players.focus();
		expect(await page.evaluate(() => window.scrollY)).toBe(before);
		await players.selectOption({ label: '4 players' });
		await expect(page).toHaveURL(/players=4/);
		// The games start right below the row, whatever the list looked like before.
		const row = (await players.boundingBox())!;
		const first = (await page.locator('a[id^="game-"]').first().boundingBox())!;
		expect(first.y).toBeGreaterThan(row.y + row.height);
		expect(first.y).toBeLessThan(row.y + row.height + 200);
		await minutes.selectOption({ label: '1 hr' });
		await expect(page).toHaveURL(/minutes=60/);

		await page.evaluate(() => window.scrollTo(0, 0));
		await expect(players).toHaveCount(0);
		await expect(page.locator('search[inert]')).toHaveCount(0);
		await expect(page.getByRole('group', { name: 'How many players?' }).getByRole('radio', { name: '4' })).toBeChecked();
		await expect(page.getByRole('group', { name: 'How much time do you have?' }).getByRole('radio', { name: '1 hr' })).toBeChecked();
	}
});

test('beside the heading, a quiet plus adds a game, even with the switch for the main location', async ({ page }) => {
	const key = await account(page);
	const home = await newLocation(key, 'Home');
	await newLocation(key, 'Holiday flat');
	await newGame(key, home, { title: 'Azul' });
	for (const width of [320, 390, 1280]) {
		await page.setViewportSize({ width, height: 800 });
		await page.goto('/games');
		const link = page.getByRole('link', { name: 'Add game', exact: true });
		await expect(link).toBeVisible();
		const heading = (await page.getByRole('heading', { name: 'Games', level: 1 }).boundingBox())!;
		const plus = (await link.boundingBox())!;
		expect(plus.x).toBeGreaterThanOrEqual(heading.x + heading.width);
		expect(Math.abs(plus.y + plus.height / 2 - heading.y - heading.height / 2)).toBeLessThan(4);
		await expect(page.getByRole('button', { name: 'Only Home', exact: true })).toBeVisible();
		expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(44);
		expect(
			await page.evaluate(() => document.documentElement.scrollWidth - document.body.getBoundingClientRect().width)
		).toBeLessThanOrEqual(0);
		// Not a filled button: “What shall we play?” stays the main action.
		await expect(page.getByRole('button', { name: 'Add game' })).toHaveCount(0);
	}
	await page.getByRole('link', { name: 'Add game', exact: true }).click();
	await expect(page).toHaveURL('/games/new');
});

test('5 players and 1 hr show exactly the matching games, ordered by recommendation', async ({
	page
}) => {
	const key = await account(page);
	const home = await newLocation(key, 'Home');
	const range = { minPlayers: 2, maxPlayers: 5 };
	await newGame(key, home, { title: 'Aside', ...range, maxMinutes: 45, poorPlayers: [5] });
	await newGame(key, home, { title: 'Middling', ...range, maxMinutes: 45, bestPlayers: [3], poorPlayers: [2] });
	await newGame(key, home, { title: 'Zenith', ...range, maxMinutes: 60, bestPlayers: [5] });
	await newGame(key, home, { title: 'Too long', ...range, maxMinutes: 90 });
	await newGame(key, home, { title: 'Only for four', minPlayers: 2, maxPlayers: 4, maxMinutes: 45 });
	await newGame(key, home, { title: 'Puzzle', maxMinutes: 45 });

	await page.goto('/games');
	await expect(titles(page, '30 to 60 min')).toHaveText([
		'Aside',
		'Middling',
		'Only for four',
		'Puzzle',
		'Zenith'
	]);
	const requests: string[] = [];
	page.on('request', (request) => requests.push(request.url()));
	await choose(page, 'How many players?', '5');
	await choose(page, 'How much time do you have?', '1 hr');
	await expect(titles(page, '30 to 60 min')).toHaveText(['Zenith', 'Middling', 'Aside']);
	await expect(titles(page, 'Missing details')).toHaveText(['Puzzle']);
	await expect(page.getByRole('link', { name: /Zenith/ })).toContainText('Best with five');
	await expect(page.getByRole('link', { name: /Aside/ })).toContainText('Not great with five');
	await expect(page.getByRole('link', { name: /Middling/ })).not.toContainText('with five');
	await expect(page).toHaveURL('/games?players=5&minutes=60');

	const search = page.getByRole('searchbox', { name: 'Search games' });
	await search.pressSequentially('no such game');
	await expect(page.getByRole('heading', { name: 'No game fits' })).toBeVisible();
	await expect(search).toHaveValue('no such game');
	await expect(search).toBeFocused();
	expect(requests).toEqual([]);
});

test('a search without a match offers to add the searched title', async ({ page }) => {
	const key = await account(page);
	await newGame(key, await newLocation(key, 'Home'), { title: 'Azul', minPlayers: 2, maxPlayers: 4 });
	await page.setViewportSize(phone);
	// Without a search text there is no title to offer.
	await page.goto('/games?players=1');
	await expect(page.getByRole('heading', { name: 'No game fits' })).toBeVisible();
	await expect(page.getByRole('link', { name: /^Add “/ })).toHaveCount(0);
	await expect(page.getByRole('button', { name: 'Reset filters' })).toBeVisible();

	await page.goto('/games');
	await ready(page);
	await page.getByRole('searchbox', { name: 'Search games' }).fill('  Wingspan  ');
	await expect(page.getByRole('heading', { name: 'No game fits' })).toBeVisible();
	await page.getByRole('link', { name: 'Add “Wingspan”' }).click();
	await expect(page).toHaveURL('/games/new?title=Wingspan');
	await expect(page.getByLabel('Title')).toHaveValue('Wingspan');
	await page.getByRole('button', { name: 'Add game' }).click();
	await expect(toast(page, '“Wingspan” is now on the shelf.')).toBeVisible();
	await expect(titles(page, 'Missing details')).toHaveText(['Azul', 'Wingspan']);

	// Characters with a meaning in an address arrive unchanged.
	const odd = 'Ticket & Ride #2 + “Europe” 100%?';
	await page.goto('/games');
	await ready(page);
	await page.getByRole('searchbox', { name: 'Search games' }).fill(odd);
	await page.getByRole('link', { name: `Add “${odd}”` }).click();
	await expect(page.getByLabel('Title')).toHaveValue(odd);

	// Only a suggestion: too long is cut to the maximum, and nothing is saved without the form.
	await page.goto(`/games/new?title=${'x'.repeat(250)}`);
	await expect(page.getByLabel('Title')).toHaveValue('x'.repeat(200));
	await page.goto('/games/new?title=%20%20');
	await expect(page.getByLabel('Title')).toHaveValue('');
});

test('a search that only finds similar titles says so and still offers to add the searched one', async ({ page }) => {
	const key = await account(page);
	const home = await newLocation(key, 'Home');
	await newGame(key, home, { title: 'Wingspan: Europe', minPlayers: 1, maxPlayers: 5, maxMinutes: 20 });
	await newGame(key, home, { title: 'Wingspan', minPlayers: 1, maxPlayers: 5, maxMinutes: 70 });
	await newGame(key, home, { title: 'Ticket to Ride: Europe', minPlayers: 2, maxPlayers: 5, maxMinutes: 60 });
	await newGame(key, home, { title: 'Orléans', minPlayers: 2, maxPlayers: 4, maxMinutes: 90 });
	await page.setViewportSize(phone);
	await page.goto('/games');
	await ready(page);
	const search = page.getByRole('searchbox', { name: 'Search games' });
	const note = page.getByText('No exact match for “Wingpsan”.');

	await search.fill('Wingpsan');
	await expect(note).toBeVisible();
	await expect(titles(page, 'Similar titles')).toHaveText(['Wingspan', 'Wingspan: Europe']);
	await expect(page.getByRole('region')).toHaveCount(1);
	await expect(page.locator('[aria-live]').filter({ hasText: 'No exact match, 2 similar titles' })).toHaveCount(1);
	await expect(search).toBeFocused();

	await search.fill('Orleans');
	await expect(titles(page, 'Similar titles')).toHaveText(['Orléans']);
	await search.fill('ride europe ticket');
	await expect(titles(page, 'Similar titles')).toHaveText(['Ticket to Ride: Europe']);

	// The text as typed: on the shelves as always, without a word about similar ones.
	await search.fill('wingspan');
	await expect(titles(page, 'Up to 30 min')).toHaveText(['Wingspan: Europe']);
	await expect(titles(page, 'Over 1 hour')).toHaveText(['Wingspan']);
	await expect(page.getByText('No exact match')).toHaveCount(0);
	await expect(page.getByRole('link', { name: /^Add “/ })).toHaveCount(0);

	// The filters apply here too.
	await search.fill('Wingpsan');
	await choose(page, 'How much time do you have?', '30 min');
	await expect(titles(page, 'Similar titles')).toHaveText(['Wingspan: Europe']);

	await page.getByRole('link', { name: 'Add “Wingpsan”' }).click();
	await expect(page).toHaveURL('/games/new?title=Wingpsan');
	await expect(page.getByLabel('Title')).toHaveValue('Wingpsan');
});

test('titles that only the other filters hide are not offered as missing', async ({ page }) => {
	const key = await account(page);
	const home = await newLocation(key, 'Home');
	const cellar = await newLocation(key, 'Cellar');
	await newGame(key, cellar, { title: 'Catan', minPlayers: 2, maxPlayers: 4, maxMinutes: 90 });
	await newGame(key, home, { title: 'Azul', minPlayers: 2, maxPlayers: 4 });
	await page.setViewportSize(phone);
	const main = page.getByRole('main');
	const hidden = page.getByRole('heading', { name: 'Hidden by the filters' });
	const reset = page.getByRole('button', { name: 'Reset filters' });
	const add = page.getByRole('link', { name: /^Add “/ });
	for (const [address, text] of [
		['/games?q=Catan&players=7', '1 title contains “Catan” but doesn’t fit the other filters.'],
		['/games?q=Cattan&players=7', 'No exact match for “Cattan”. 1 similar title doesn’t fit the other filters.'],
		['/games?q=Catan&minutes=30', '1 title contains “Catan” but doesn’t fit the other filters.'],
		['/games?q=Catan&location=main', '1 title contains “Catan” but doesn’t fit the other filters.']
	]) {
		await page.goto(address);
		await expect(hidden, address).toBeVisible();
		await expect(main.getByText(text).last(), address).toBeVisible();
		await expect(page.locator('[aria-live]').filter({ hasText: text })).toHaveCount(1);
		// Resetting comes first, adding stays possible.
		await expect(main.locator('.actions').getByRole('button').or(main.locator('.actions').getByRole('link'))).toHaveText([
			'Reset filters',
			/^Add “/
		]);
	}

	await page.goto('/games?q=Cattan&players=7&minutes=30&location=main');
	await reset.click();
	await expect(page).toHaveURL('/games?q=Cattan');
	await expect(page.getByRole('searchbox', { name: 'Search games' })).toHaveValue('Cattan');
	await expect(titles(page, 'Similar titles')).toHaveText(['Catan']);
	await expect(page.getByRole('heading', { level: 1, name: 'Games' })).toBeFocused();

	// Nothing there at all: as before, and resetting clears everything.
	await page.goto('/games?q=Everdell&players=7');
	await expect(page.getByRole('heading', { name: 'No game fits' })).toBeVisible();
	await expect(hidden).toHaveCount(0);
	await expect(add).toHaveText('Add “Everdell”');
	await reset.click();
	await expect(page).toHaveURL('/games');
});

test('filters survive reloading, choosing a game and Back', async ({ page }) => {
	await page.setViewportSize(phone);
	const key = await account(page);
	const home = await newLocation(key, 'Home');
	await newGame(key, home, { title: 'Azul', minPlayers: 2, maxPlayers: 4, maxMinutes: 45 });
	await newGame(key, home, { title: 'Solo', minPlayers: 1, maxPlayers: 1, maxMinutes: 45 });

	await page.goto('/diary');
	await page.getByRole('link', { name: 'Games' }).click();
	await choose(page, 'How many players?', '4');
	await page.getByRole('searchbox').fill('az');
	const filtered = '/games?q=az&players=4';
	await expect(page).toHaveURL(filtered);
	await page.reload();
	await expect(page.getByRole('radio', { name: '4' })).toBeChecked();
	await expect(page.getByRole('searchbox')).toHaveValue('az');
	await expect(titles(page, '30 to 60 min')).toHaveText(['Azul']);

	await page.getByRole('link', { name: /Azul/ }).click();
	await expect(page.getByRole('dialog', { name: 'Azul' })).toBeVisible();
	await expect(page).toHaveURL(/\/games\/\d+\?q=az&players=4$/);
	await page.goBack();
	await expect(page.getByRole('dialog')).toHaveCount(0);
	await expect(page).toHaveURL(filtered);
	await expect(page.getByRole('radio', { name: '4' })).toBeChecked();

	await page.getByRole('link', { name: 'Diary' }).click();
	await expect(page).toHaveURL('/diary');
	await page.goBack();
	await expect(page).toHaveURL(filtered);
	await expect(titles(page, '30 to 60 min')).toHaveText(['Azul']);
});

test('the switch for the main location appears from two locations on', async ({ page }) => {
	const key = await account(page);
	const home = await newLocation(key, 'Home');
	await newGame(key, home, { title: 'Azul', maxMinutes: 45 });
	await page.goto('/games');
	await expect(titles(page, '30 to 60 min')).toHaveText(['Azul']);
	const toggle = page.getByRole('button', { name: 'Only Home', exact: true });
	await expect(toggle).toHaveCount(0);

	const second = await newLocation(key, 'Cellar');
	await newGame(key, second, { title: 'Catan', maxMinutes: 45 });
	await page.reload();
	await expect(page.getByRole('link', { name: /Catan/ })).toContainText('Location: Cellar');
	await expect(page.getByRole('link', { name: /Azul/ })).not.toContainText('Location');
	await toggle.click();
	await expect(titles(page, '30 to 60 min')).toHaveText(['Azul']);
	await expect(page).toHaveURL('/games?location=main');
});

test('a game fills the screen at every width, in the colours of its poster', async ({ page }) => {
	const key = await account(page);
	const home = await newLocation(key, 'Home');
	const azul = await newGame(key, home, { title: 'Azul', maxMinutes: 45, color: 3 });
	for (const width of [320, 390, 768, 1280]) {
		await page.setViewportSize({ width, height: 800 });
		await page.goto('/games');
		const link = page.getByRole('link', { name: /Azul/ });
		await link.focus();
		await page.keyboard.press('Enter');
		await expect(page).toHaveURL(`/games/${azul.id}`);
		const game = page.getByRole('dialog', { name: 'Azul' });
		await expect(game).toBeVisible();
		await expect(game).toHaveCSS('background-color', 'rgb(255, 145, 102)');
		await expect
			.poll(() => game.boundingBox())
			.toEqual({ x: 0, y: 0, width: await page.evaluate(() => document.body.getBoundingClientRect().width), height: 800 });
		// Poster right below the bar with the way back, from 720 px on the left; the title is never on it.
		const poster = (await game.locator('svg[viewBox="0 0 300 400"]').boundingBox())!;
		const title = (await game.getByRole('heading', { name: 'Azul' }).boundingBox())!;
		expect(poster.x).toBe(0);
		const back = (await game.getByRole('link', { name: 'Back', exact: true }).boundingBox())!;
		expect(poster.y).toBeGreaterThanOrEqual(back.y + back.height);
		expect(poster.y).toBeLessThan(70);
		if (width < 720) expect(title.y).toBeGreaterThanOrEqual(poster.y + poster.height);
		else expect(title.x).toBeGreaterThanOrEqual(poster.x + poster.width);

		await page.keyboard.press('Escape');
		await expect(detail(page)).toHaveCount(0);
		await expect(page).toHaveURL('/games');
		await expect(link).toBeFocused();
	}
});

test('a direct link shows the game; Close leads to its poster in the collection', async ({ page }) => {
	const key = await account(page);
	await newLocation(key, 'Home');
	const rows = Array.from({ length: 60 }, (_, i) => ({ title: `Game ${i + 10}`, location: 'Home', maxMinutes: 45 }));
	await restOk(key, 'POST', '/games/import', { dryRun: false, rows });
	const { id } = (await restOk(key, 'GET', '/games?text=Game%2060')).games[0];
	for (const size of [phone, desktop]) {
		await page.setViewportSize(size);
		await page.goto(`/games/${id}`);
		await expect(page.getByRole('dialog', { name: 'Game 60' })).toBeVisible();
		// The game is really modal: the collection below cannot be used.
		await expect(page.locator('dialog:modal')).toHaveCount(1);
		await expect(detail(page).getByRole('link', { name: 'Back', exact: true })).toBeFocused();
		await close(page);
		await expect(page).toHaveURL('/games');
		await expect(detail(page)).toHaveCount(0);
		const tile = page.getByRole('link', { name: /Game 60/ });
		await expect(tile).toBeFocused();
		await expect(tile).toBeInViewport();
	}
});

test('even after opening a game directly, the message lies on top of the game and not behind it', async ({ page }) => {
	const key = await account(page);
	const home = await newLocation(key, 'Home');
	await newLocation(key, 'Cellar');
	const game = await newGame(key, home, { title: 'Azul' });
	await page.goto(`/games/${game.id}`);
	// Stays open for the second round, once it has been remembered.
	await part(page, 'Location');
	await expect.poll(() => page.evaluate(() => localStorage.getItem('game-sections'))).toContain('true');
	// Pressing a place adds it, pressing it again takes it away.
	for (const [size, text] of [[phone, 'now'], [desktop, 'no longer']] as const) {
		await page.setViewportSize(size);
		await page.goto(`/games/${game.id}`);
		await detail(page).getByRole('button', { name: 'Cellar' }).click();
		const message = page.getByText(`“Azul” is ${text} at Cellar`);
		await expect(message).toBeVisible();
		const onTop = await message.evaluate((element) => {
			const box = element.getBoundingClientRect();
			return document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2) === element;
		});
		expect(onTop).toBe(true);
	}
});

test.describe('without JavaScript', () => {
	test.use({ javaScriptEnabled: false });

	test('collection, game and Close are there, and moving works', async ({ page }) => {
		const key = await account(page);
		const home = await newLocation(key, 'Home');
		await newLocation(key, 'Cellar');
		const azul = await newGame(key, home, { title: 'Azul', maxMinutes: 45 });
		for (const size of [phone, desktop]) {
			await page.setViewportSize(size);
			await page.goto('/games?minutes=60');
			const link = page.getByRole('link', { name: /Azul/ });
			await expect(link.locator('svg')).toBeVisible();
			await link.click();
			await expect(page).toHaveURL(`/games/${azul.id}?minutes=60`);
			const game = page.getByRole('dialog', { name: 'Azul' });
			// The collection behind it cannot be used: the first tab stop is in the game.
			await page.keyboard.press('Tab');
			await expect(game.getByRole('link', { name: 'Back', exact: true })).toBeFocused();
			expect(await game.boundingBox()).toMatchObject({ x: 0, y: 0, height: 800 });
			await part(page, 'Location');
			// On the phone the second place is added, on the computer taken away again.
			await game.getByRole('button', { name: 'Cellar' }).click();
			await part(page, 'Location');
			await expect(page.getByRole('dialog', { name: 'Azul' }).getByRole('button', { name: 'Cellar' })).toHaveAttribute('aria-pressed', String(size === phone));
			await page.getByRole('link', { name: 'Back', exact: true }).click();
			await expect(page).toHaveURL('/games?minutes=60');
			await expect(page.getByRole('dialog')).toHaveCount(0);
		}
	});
});

test('from the game, “Edit” leads to the form and not back to the list', async ({ page }) => {
	const key = await account(page);
	const game = await newGame(key, await newLocation(key), { title: 'Azul' });
	await page.setViewportSize(phone);
	await page.goto('/games');
	await page.getByRole('link', { name: /Azul/ }).click();
	await page.getByRole('dialog').getByRole('link', { name: 'Edit', exact: true }).click();
	await expect(page.getByLabel('Title')).toHaveValue('Azul');
	// A late `close` of the removed dialog used to lead back.
	await page.waitForTimeout(300);
	await expect(page).toHaveURL(`/games/${game.id}/edit`);
});

for (const [name, leave] of [
	['Close', (page: Page) => close(page)],
	['Escape', (page: Page) => page.keyboard.press('Escape')],
	['Back', async (page: Page) => void (await page.goBack())]
] as const) {
	test(`${name} leads to the same position in the collection, the focus to the poster`, async ({ page }) => {
		const key = await account(page);
		await newLocation(key, 'Home');
		const rows = Array.from({ length: 100 }, (_, i) => ({ title: `Game ${i + 100}`, location: 'Home', maxMinutes: 45 }));
		await restOk(key, 'POST', '/games/import', { dryRun: false, rows });
		for (const size of [phone, desktop]) {
			await page.setViewportSize(size);
			await page.goto('/games');
			const link = page.getByRole('link', { name: /Game 175/ });
			await link.scrollIntoViewIfNeeded();
			const before = await page.evaluate(() => scrollY);
			expect(before).toBeGreaterThan(500);
			await link.click();
			await expect(page.getByRole('dialog', { name: 'Game 175' })).toBeVisible();
			await leave(page);
			await expect(page).toHaveURL('/games');
			await expect(detail(page)).toHaveCount(0);
			await expect.poll(() => page.evaluate(() => scrollY)).toBe(before);
			await expect(link).toBeFocused();
		}
	});
}

test('several locations: added and taken away in the opened part “Location”', async ({ page }) => {
	const key = await account(page);
	const home = await newLocation(key, 'Home');
	await newLocation(key, 'Cellar');
	const game = await newGame(key, home, { title: 'Azul', maxMinutes: 45 });
	await page.setViewportSize(phone);
	await page.goto(`/games/${game.id}?minutes=60`);
	const sheet = page.getByRole('dialog', { name: 'Azul' });
	// What is folded away is not there for screen readers either; the heading names the place.
	await expect(sheet.getByRole('button', { name: 'Home' })).toHaveCount(0);
	await expect(sheet.getByText('Home').first()).toBeVisible();
	await part(page, 'Location');
	await expect(sheet.getByRole('button', { name: 'Home' })).toHaveAttribute('aria-pressed', 'true');
	await sheet.getByRole('button', { name: 'Cellar' }).click();
	await expect(toast(page, '“Azul” is now at Cellar')).toBeVisible();
	await expect(sheet.getByText('Home, Cellar')).toBeAttached();
	expect((await restOk(key, 'GET', `/games/${game.id}`)).locationIds).toEqual([home, expect.any(Number)]);
	await sheet.getByRole('button', { name: 'Home' }).click();
	await expect(toast(page, '“Azul” is no longer at Home')).toBeVisible();
	// The last one cannot go.
	await sheet.getByRole('button', { name: 'Cellar' }).click();
	await expect(toast(page, 'A game needs at least one location.')).toBeVisible();
	await expect(sheet.getByRole('button', { name: 'Cellar' })).toHaveAttribute('aria-pressed', 'true');
	await expect(page).toHaveURL(`/games/${game.id}?minutes=60`);
	await page.keyboard.press('Escape');
	await expect(page.getByRole('link', { name: /Azul/ })).toContainText('Location: Cellar');
});

test('estimates are marked and can be confirmed', async ({ page }) => {
	const key = await account(page);
	const home = await newLocation(key, 'Home');
	const game = await newGame(key, home, {
		title: 'Azul',
		minPlayers: 2,
		maxPlayers: 4,
		bestPlayers: [3, 4],
		poorPlayers: [2],
		maxMinutes: 45,
		categories: ['Family'],
		mode: 'teams',
		estimated: ['minPlayers', 'maxPlayers', 'bestPlayers', 'poorPlayers', 'maxMinutes', 'categories', 'mode']
	});
	await page.goto(`/games/${game.id}`);
	const confirm = detail(page).getByRole('button', { name: /Looks right/ });
	// One line for everything that is visible together; what is folded away has one of its own.
	await expect(detail(page)).toContainText('Best with 3 or 4, not great with 2');
	await expect(confirm).toHaveCount(1);
	await part(page, 'About');
	await expect(confirm).toHaveCount(2);
	await expect(detail(page).getByText('* estimated', { exact: true })).toHaveCount(2);
	// Every marked value says so to screen readers.
	await expect(detail(page).getByText('(estimated)')).toHaveCount(5);
	await confirm.first().click();
	await expect(toast(page, 'Players, Playing time, Recommended player count: confirmed.')).toBeVisible();
	await expect(confirm).toHaveCount(1);
	await expect(confirm).toBeFocused();
	expect((await restOk(key, 'GET', `/games/${game.id}`)).estimated).toEqual(['categories', 'mode']);
	await page.keyboard.press('Enter');
	await expect(confirm).toHaveCount(0);
	await expect(detail(page).getByRole('link', { name: 'Log a play' })).toBeFocused();
});

test('a recommendation without a known player count appears in the details without “unknown”', async ({ page }) => {
	const key = await account(page);
	const game = await newGame(key, await newLocation(key, 'Home'), { title: 'Azul', bestPlayers: [3], poorPlayers: [1] });
	await page.goto(`/games/${game.id}`);
	await expect(detail(page).getByText('Best with 3, not great with 1')).toBeVisible();
	await expect(detail(page).getByRole('term').filter({ hasText: 'Players' })).toHaveCount(0);
	// Where really nothing is known, it stays “unknown”.
	const bare = await newGame(key, await newLocation(key, 'Cellar'), { title: 'Catan' });
	await page.goto(`/games/${bare.id}`);
	await expect(detail(page).getByRole('definition').first()).toHaveText('unknown');
});

test('if “Looks right” fails, the focus stays on the pressed button and does not jump to the first one', async ({ page }) => {
	const key = await account(page);
	const game = await newGame(key, await newLocation(key, 'Home'), {
		title: 'Azul',
		minPlayers: 2,
		maxPlayers: 4,
		mode: 'teams',
		estimated: ['minPlayers', 'maxPlayers', 'mode']
	});
	await page.goto(`/games/${game.id}`);
	await part(page, 'About');
	await expect(detail(page).getByRole('button', { name: /Looks right/ })).toHaveCount(2);
	await page.route(/\/games\/\d+\?\/confirm/, (route) => route.abort());
	const second = detail(page).getByRole('button', { name: 'Looks right: How it plays' });
	await second.click();
	await expect(toast(page, 'That didn’t work. Try again.')).toBeVisible();
	await expect(detail(page).getByRole('button', { name: /Looks right/ })).toHaveCount(2);
	await expect(second).toBeEnabled();
	await expect(second).toBeFocused();
	// The same with the keyboard: Enter on the second button.
	await second.press('Enter');
	await expect(toast(page, 'That didn’t work. Try again.')).toBeVisible();
	await expect(second).toBeFocused();
});

test('details name the recommended player count, rank and the latest plays', async ({ page }) => {
	const key = await account(page);
	const home = await newLocation(key, 'Home');
	const game = await newGame(key, home, {
		title: 'Azul',
		minPlayers: 2,
		maxPlayers: 4,
		bestPlayers: [3, 4],
		poorPlayers: [2],
		complexity: 'medium',
		categories: ['Tile-laying', 'Family'],
		note: '<b>Tiles</b>\nsecond line'
	});
	const other = await newGame(key, home, { title: 'Catan' });
	for (let day = 1; day <= 6; day++) {
		await restOk(key, 'POST', '/plays', { gameId: game.id, playedOn: `2026-11-0${day}`, newPlayers: ['Anna'] }, 201);
	}
	await restOk(key, 'POST', '/plays', { gameId: other.id, playedOn: '2026-11-01' }, 201);

	await page.goto(`/games/${game.id}`);
	const column = detail(page);
	await expect(column).toContainText('Best with 3 or 4, not great with 2');
	await expect(column).toContainText('2–4');
	await expect(column).not.toContainText('estimated');
	await expect(column).toContainText('Medium');
	await expect(column).toContainText('Tile-laying, Family');
	await expect(column).toContainText('<b>Tiles</b>');
	await expect(column).toContainText('6 plays, rank 1 of 2');
	await part(page, 'Plays');
	const plays = column.getByRole('list', { name: 'Latest plays' }).getByRole('listitem');
	await expect(plays).toHaveCount(5);
	await expect(plays.first()).toContainText('6 Nov 2026');
	await expect(plays.first()).toContainText('Home, with Anna');
	await expect(column.getByRole('link', { name: 'Log a play' })).toHaveAttribute(
		'href',
		`/diary/new?game=${game.id}`
	);

	await close(page);
	await page.getByRole('link', { name: /Catan/ }).click();
	await expect(column.getByRole('heading', { name: 'Catan' })).toBeVisible();
	await expect(column).not.toContainText('Best with');
	// What is open applies to every game and survives a reload.
	await expect(column).toContainText('1 play, rank 2 of 2');
	const list = column.getByRole('list', { name: 'Latest plays' });
	await expect(list).toBeVisible();
	await page.reload();
	await expect(list).toBeVisible();
	await part(page, 'Plays');
	await expect(list).toBeHidden();
});

test('with plays a game can be archived, without them deleted only after a confirmation', async ({
	page
}) => {
	const key = await account(page);
	const home = await newLocation(key, 'Home');
	const played = await newGame(key, home, { title: 'Azul', maxMinutes: 45 });
	const fresh = await newGame(key, home, { title: 'Catan', maxMinutes: 45 });
	await newGame(key, home, { title: 'Dominion', maxMinutes: 45 });
	await restOk(key, 'POST', '/plays', { gameId: played.id }, 201);

	await page.goto('/games?minutes=60');
	await page.getByRole('link', { name: /Azul/ }).click();
	// Not on the page of the game, but below the form.
	await expect(detail(page).getByRole('button', { name: 'Archive' })).toHaveCount(0);
	await toEdit(page);
	await expect(page.getByRole('button', { name: 'Delete' })).toHaveCount(0);
	await page.getByRole('button', { name: 'Archive' }).click();
	await expect(toast(page, '“Azul” is now in the archive.')).toBeVisible();
	await expect(page).toHaveURL('/games?minutes=60');
	await expect(titles(page, '30 to 60 min')).toHaveText(['Catan', 'Dominion']);

	await page.getByRole('link', { name: /Catan/ }).click();
	await toEdit(page);
	await expect(page.getByRole('button', { name: 'Archive' })).toHaveCount(0);
	await page.getByRole('button', { name: 'Delete' }).click();
	await page.getByRole('button', { name: 'Cancel' }).click();
	await expect(page.getByRole('button', { name: 'Delete' })).toBeFocused();
	await page.getByRole('button', { name: 'Delete' }).click();
	await page.getByRole('button', { name: 'Yes, delete' }).click();
	await expect(toast(page, '“Catan” has been deleted.')).toBeVisible();
	await expect(titles(page, '30 to 60 min')).toHaveText(['Dominion']);
	expect((await restOk(key, 'GET', '/games')).games).toHaveLength(1);

	// An archived game stays reachable through its link, without buttons that do not work.
	await page.goto(`/games/${played.id}`);
	await expect(detail(page)).toContainText('In the archive, no longer on the shelf');
	await expect(detail(page).getByRole('button', { name: 'Archive' })).toHaveCount(0);
	await expect(detail(page).getByRole('heading', { name: 'Location' })).toHaveCount(0);
	await toEdit(page);
	await expect(page.getByRole('button', { name: /Archive|Delete/ })).toHaveCount(0);
	expect((await page.goto(`/games/${fresh.id}`))!.status()).toBe(404);
	await expect(page.getByText('This game doesn’t exist.')).toBeVisible();
});

test('editing: errors at the field, inputs stay, only what was changed becomes your own', async ({ page }) => {
	const key = await account(page);
	const home = await newLocation(key, 'Home');
	const second = await newLocation(key, 'Cellar');
	const game = await newGame(key, home, {
		title: 'Azul',
		minPlayers: 2,
		maxPlayers: 4,
		categories: ['Tile-laying'],
		estimated: ['minPlayers', 'maxPlayers', 'categories']
	});
	await page.goto(`/games/${game.id}?minutes=60`);
	await detail(page).getByRole('link', { name: 'Edit', exact: true }).click();
	await expect(page).toHaveURL(`/games/${game.id}/edit?minutes=60`);
	const max = page.getByLabel('Maximum players');
	await expect(max).toHaveValue('4');
	await expect(max).toHaveAccessibleDescription(
		'Estimated. If you change it, your value counts.'
	);
	await page.getByLabel('Title').fill('Azul Mini');
	await page.getByRole('group', { name: 'Locations' }).getByRole('button', { name: 'Cellar' }).click();
	await page.getByRole('group', { name: 'Locations' }).getByRole('button', { name: 'Home' }).click();
	await max.fill('1');
	await choose(page, 'Complexity', 'Light');
	await page.getByLabel('Played before the app?').selectOption('Yes');
	await page.getByText('Picture and poster').click();
	await expect(page.getByLabel('Motif').getByRole('option')).toHaveCount(22);
	await expect(page.getByLabel('Motif')).toHaveValue('');
	await page.getByLabel('Motif').selectOption('Gem');
	await page.getByRole('radio', { name: 'Light green' }).check();
	await page.getByLabel('Note').fill('For in between');
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(max).toHaveAccessibleDescription(/can’t be below the minimum/);
	await expect(max).toBeFocused();
	await expect(page.getByLabel('Title')).toHaveValue('Azul Mini');
	await expect(page.getByLabel('Note')).toHaveValue('For in between');
	await expect(page.getByRole('radio', { name: 'Light', exact: true })).toBeChecked();

	await max.fill('5');
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(page).toHaveURL(`/games/${game.id}?minutes=60`);
	await expect(toast(page, 'Saved.')).toBeVisible();
	await expect(detail(page).getByRole('heading', { name: 'Azul Mini' })).toBeVisible();
	expect(await restOk(key, 'GET', `/games/${game.id}`)).toMatchObject({
		title: 'Azul Mini',
		locationIds: [second],
		minPlayers: 2,
		maxPlayers: 5,
		complexity: 'light',
		playedBefore: true,
		color: 5,
		motif: 'gem',
		note: 'For in between',
		categories: ['Tile-laying'],
		estimated: ['minPlayers', 'categories']
	});
});

for (const [name, leave, target] of [
	['Back', (page: Page) => page.goBack(), /\/games$/],
	['Edit', (page: Page) => detail(page).getByRole('link', { name: 'Edit', exact: true }).click(), /\/games\/\d+\/edit$/],
	['Log a play', (page: Page) => detail(page).getByRole('link', { name: 'Log a play' }).click(), /\/diary\/new\?game=\d+$/],
	[
		'Delete',
		async (page: Page) => {
			await toEdit(page);
			await page.getByRole('button', { name: 'Delete' }).click();
			await page.getByRole('button', { name: 'Yes, delete' }).click();
		},
		/\/games$/
	]
] as const) {
	test(`${name} leaves the open game without an error and stays at the target`, async ({ page }) => {
		const errors: string[] = [];
		page.on('pageerror', (error) => errors.push(error.message));
		const key = await account(page);
		const home = await newLocation(key, 'Home');
		await newGame(key, home, { title: 'Azul' });
		await newGame(key, home, { title: 'Catan' });
		await page.goto('/more');
		await page.getByRole('navigation', { name: 'Sections' }).getByRole('link', { name: 'Games' }).click();
		await page.getByRole('link', { name: /Azul/ }).click();
		await expect(page.getByRole('dialog', { name: 'Azul' })).toBeVisible();
		await leave(page);
		await expect(page).toHaveURL(target);
		// The `close` of the removed dialog arrives later and must not lead back once more.
		await page.waitForTimeout(300);
		await expect(page).toHaveURL(target);
		expect(errors).toEqual([]);
	});
}

test('if a moved game no longer matches the filter, the focus goes to the heading on closing', async ({ page }) => {
	const key = await account(page);
	const home = await newLocation(key, 'Home');
	await newLocation(key, 'Cellar');
	await newGame(key, home, { title: 'Azul' });
	await newGame(key, home, { title: 'Catan' });
	await page.goto('/games?location=main');
	await page.getByRole('link', { name: /Azul/ }).click();
	await part(page, 'Location');
	await detail(page).getByRole('button', { name: 'Cellar' }).click();
	await expect(detail(page).getByRole('button', { name: 'Cellar' })).toHaveAttribute('aria-pressed', 'true');
	await detail(page).getByRole('button', { name: 'Home' }).click();
	await expect(detail(page).getByRole('button', { name: 'Home' })).toHaveAttribute('aria-pressed', 'false');
	await close(page);
	await expect(page).toHaveURL('/games?location=main');
	await expect(page.getByRole('link', { name: /Azul/ })).toHaveCount(0);
	await expect(page.getByRole('heading', { level: 1, name: 'Games' })).toBeFocused();
});

test('the switch names the main location and shortens long names at 320 px without crowding out the search', async ({ page }) => {
	const key = await account(page);
	const name = 'Holiday flat on the Baltic coast';
	await newGame(key, await newLocation(key, name), { title: 'Azul' });
	await newLocation(key, 'Cellar');
	await page.setViewportSize({ width: 320, height: 700 });
	await page.goto('/games');
	const toggle = page.getByRole('button', { name: `Only ${name}`, exact: true });
	const box = (await toggle.boundingBox())!;
	expect(box.x + box.width).toBeLessThanOrEqual(await page.evaluate(() => document.body.clientWidth - 16));
	expect(box.height).toBeLessThanOrEqual(48);
	const label = toggle.getByText(`Only ${name}`);
	await expect(label).toHaveCSS('text-overflow', 'ellipsis');
	expect(await label.evaluate((node) => node.scrollWidth > node.clientWidth)).toBe(true);
	expect((await page.getByRole('searchbox').boundingBox())!.width).toBeGreaterThanOrEqual(100);

	// The usual name fits completely.
	withDb((db) => db.prepare('UPDATE locations SET name = ? WHERE name = ?').run('Home', name));
	await page.reload();
	await page.evaluate(() => document.fonts.ready);
	const usual = page.getByRole('button', { name: 'Only Home', exact: true }).getByText('Only Home');
	// Measured in fractions: even half a pixel too much shortens the text.
	const [needed, available] = await usual.evaluate((node) => {
		const range = document.createRange();
		range.selectNodeContents(node);
		return [range.getBoundingClientRect().width, node.getBoundingClientRect().width];
	});
	expect(needed).toBeLessThanOrEqual(available);
});

test('ordinary words in the title of a game stay whole, very long ones are hyphenated', async ({ page }) => {
	const key = await account(page);
	const home = await newLocation(key, 'Home');
	const usual = await newGame(key, home, { title: 'Städte und Ritter, Erweiterung für sechs (Sonderausgabe)' });
	const long = await newGame(key, home, { title: 'Donaudampfschifffahrtsgesellschaftskapitänspatent' });
	const split = () => splitWords(page.getByRole('dialog').getByRole('heading', { level: 2 }));
	for (const width of [320, 390, 768, 1280]) {
		await page.setViewportSize({ width, height: 800 });
		await page.goto(`/games/${usual.id}`);
		await page.evaluate(() => document.fonts.ready);
		expect(await split(), String(width)).toEqual([]);
	}
	await page.setViewportSize({ width: 320, height: 800 });
	await page.goto(`/games/${long.id}`);
	expect(await split()).toHaveLength(1);
});

const counts = (page: Page, list: string) => page.getByRole('group', { name: list, exact: true });
const count = (page: Page, list: string, n: number) =>
	counts(page, list).getByRole('button', { name: String(n), exact: true });

test('usual long titles break no word without a hyphen on the game page and below the poster', async ({ page }) => {
	const key = await account(page);
	const home = await newLocation(key);
	const broken: string[] = [];
	for (const title of ['Carcassonne', 'Die Quacksalber von Quedlinburg', 'Heckmeck am Bratwurmeck', 'Scheibenwelt', 'Millionenstadt', 'Die Siedler von Catan', 'Mensch-ärgere-dich-nicht', 'Rock-Paper-Scissors Deluxe']) {
		const game = await newGame(key, home, { title });
		await page.goto(`/games/${game.id}`);
		await page.evaluate(() => document.fonts.ready);
		for (const width of [320, 360, 390, 412, 768, 1280]) {
			await page.setViewportSize({ width, height: 800 });
			for (const [place, node] of [
				['game page', detail(page).getByRole('heading', { level: 2 })],
				['collection', page.locator(`#game-${game.id} b`)]
			] as const) {
				for (const word of await brokenWords(node)) broken.push(`${place}: ${word} at ${width} px`);
			}
		}
	}
	expect(broken).toEqual([]);
});

test('even with a greatly enlarged system font no word breaks without a hyphen below the poster and in lists', async ({ page }) => {
	const key = await account(page);
	const home = await newLocation(key);
	const titles = ['Carcassonne', 'Burgen', 'Pandemie', 'Zauberberg', 'Himmelsscheibe', 'Mensch-ärgere-dich-nicht'];
	const games = [];
	for (const title of titles) games.push(await newGame(key, home, { title }));
	await page.setViewportSize({ width: 320, height: 800 });
	const away = await newLocation(key, 'Ferienwohnung Ostseeküste');
	games.push(await newGame(key, away, { title: 'Azul' }));
	titles.push('Azul');
	const broken: string[] = [];
	const whole = new Set<string>();
	for (const [path, node] of [
		['/games', (id: number) => page.locator(`#game-${id}`)],
		['/stats?list=open', (id: number) => page.getByRole('dialog').locator(`a[href^="/games/${id}"] b`)]
	] as const) {
		await page.goto(path);
		await page.evaluate(() => document.fonts.ready);
		for (const size of ['100%', '150%', '200%', '250%']) {
			await page.evaluate((size) => (document.documentElement.style.fontSize = size), size);
			for (const [i, { id }] of games.entries()) {
				for (const word of await brokenWords(node(id))) broken.push(`${path}: ${word} at ${size}`);
				if (!(await splitWords(node(id))).length) whole.add(titles[i]);
			}
		}
	}
	expect(broken).toEqual([]);
	expect(whole).toEqual(new Set(titles));
});

test('a title with hyphens is also called what it is spelled like for screen readers', async ({ page }) => {
	const key = await account(page);
	const home = await newLocation(key);
	const title = 'Mensch-ärgere-dich-nicht';
	const game = await newGame(key, home, { title });
	await restOk(key, 'POST', '/plays', { gameId: game.id, playedOn: '2026-12-01' }, 201);
	for (const width of [320, 1280]) {
		await page.setViewportSize({ width, height: 800 });
		for (const path of ['/games', '/stats', '/diary']) {
			await page.goto(path);
			await expect(page.getByRole('main').getByRole('link', { name: title }).first(), `${path} at ${width} px`).toBeVisible();
		}
	}
});

test('the browser’s text search finds titles of several words in collection, diary and stats', async ({ page }) => {
	const key = await account(page);
	const home = await newLocation(key);
	for (const title of ['Die Quacksalber von Quedlinburg', 'Catan – Das Spiel', 'Rock-Paper-Scissors Deluxe']) {
		const game = await newGame(key, home, { title });
		await restOk(key, 'POST', '/plays', { gameId: game.id, playedOn: '2026-12-01' }, 201);
	}
	const missed: string[] = [];
	for (const width of [390, 1280]) {
		await page.setViewportSize({ width, height: 800 });
		for (const path of ['/games', '/diary', '/stats']) {
			await page.goto(path);
			await expect(page.getByRole('main').getByText('Deluxe').first()).toBeVisible();
			for (const text of ['Die Quacksalber von Quedlinburg', 'Catan – Das Spiel', 'Rock-Paper-Scissors Deluxe', 'von Quedlinburg']) {
				const found = await page.evaluate((text) => {
					getSelection()!.removeAllRanges();
					// Text, upper and lower case, backwards, from the start again at the end
					return (window as unknown as { find(...options: unknown[]): boolean }).find(text, true, false, true);
				}, text);
				if (!found) missed.push(`${path} at ${width} px: ${text}`);
			}
		}
	}
	expect(missed).toEqual([]);
});

test('Reset filters clears all filters and puts the focus on the heading', async ({ page }) => {
	const key = await account(page);
	await newGame(key, await newLocation(key, 'Home'), { title: 'Azul' });
	await newLocation(key, 'Cellar');
	await page.goto('/games?q=xyz&players=5&minutes=30&location=main');
	await page.getByRole('button', { name: 'Reset filters' }).click();
	await expect(page).toHaveURL('/games');
	await expect(page.getByRole('link', { name: /Azul/ })).toBeVisible();
	await expect(page.getByRole('searchbox', { name: 'Search games' })).toHaveValue('');
	await expect(page.getByRole('group', { name: 'How many players?' }).getByRole('radio', { name: 'Any' })).toBeChecked();
	await expect(page.getByRole('group', { name: 'How much time do you have?' }).getByRole('radio', { name: 'Any' })).toBeChecked();
	await expect(page.getByRole('button', { name: 'Only Home' })).toHaveAttribute('aria-pressed', 'false');
	await expect(page.getByRole('heading', { name: 'Games', level: 1 })).toBeFocused();
});

test('without JavaScript, an invalid motif or an invalid colour gives the form with a message, not a crash', async ({ page }) => {
	const key = await account(page);
	const locationId = String(await newLocation(key));
	for (const wrong of <Record<string, string>[]>[{ color: '99' }, { motif: 'dragon' }, { motif: 'constructor' }]) {
		const response = await page.request.post('/games/new', {
			headers: { origin: app, accept: 'text/html' },
			form: { title: 'Azul', locationId, ...wrong }
		});
		expect(response.status(), JSON.stringify(wrong)).toBe(400);
		expect(await response.text()).toContain('value="Azul"');
	}
});

test('the form changes both lists of the recommended player count; a number is in only one of them', async ({
	page
}) => {
	await page.setViewportSize(desktop);
	const key = await account(page);
	const game = await newGame(key, await newLocation(key, 'Home'), {
		title: 'Azul',
		minPlayers: 2,
		maxPlayers: 4,
		bestPlayers: [3],
		poorPlayers: [2],
		estimated: ['minPlayers', 'bestPlayers', 'poorPlayers']
	});
	await page.goto(`/games/${game.id}/edit`);

	// Only the allowed player count can be chosen; the saved numbers are chosen.
	for (const list of ['Best with', 'Not great with']) {
		for (const n of [1, 5, 6, 7, 8]) await expect(count(page, list, n)).toBeDisabled();
		for (const n of [2, 3, 4]) await expect(count(page, list, n)).toBeEnabled();
		await expect(counts(page, list).getByRole('button')).toHaveCount(8);
		await expect(counts(page, list)).toHaveAccessibleDescription('Estimated. If you change it, your value counts.');
	}
	await expect(count(page, 'Best with', 3)).toHaveAttribute('aria-pressed', 'true');
	await expect(count(page, 'Not great with', 2)).toHaveAttribute('aria-pressed', 'true');

	// A number that moves to the other list disappears from the first.
	await count(page, 'Best with', 4).click();
	await count(page, 'Not great with', 3).click();
	await expect(count(page, 'Best with', 3)).toHaveAttribute('aria-pressed', 'false');
	await expect(count(page, 'Not great with', 3)).toHaveAttribute('aria-pressed', 'true');
	await expect(page.getByText('3 is now under “Not great with” and no longer under “Best with”.')).toBeAttached();
	await count(page, 'Best with', 3).click();
	await expect(count(page, 'Not great with', 3)).toHaveAttribute('aria-pressed', 'false');
	await count(page, 'Best with', 3).click();
	await count(page, 'Not great with', 3).click();

	await page.getByRole('button', { name: 'Save' }).click();
	await expect(page).toHaveURL(`/games/${game.id}`);
	// Both lists were changed and so count as the person's own; the player count stays estimated.
	expect(await restOk(key, 'GET', `/games/${game.id}`)).toMatchObject({
		bestPlayers: [4],
		poorPlayers: [2, 3],
		estimated: ['minPlayers']
	});
	await expect(detail(page)).toContainText('Best with 4, not great with 2 or 3');
});

test('a new game takes the lists of the recommended player count from the form', async ({ page }) => {
	const key = await account(page);
	await newLocation(key, 'Home');
	await page.goto('/games/new');
	await page.waitForLoadState('networkidle');
	await page.getByLabel('Title').fill('Wingspan');
	// Without limits every number can be chosen; with limits the others are locked.
	await expect(count(page, 'Best with', 8)).toBeEnabled();
	await page.getByLabel('Minimum players').fill('1');
	await page.getByLabel('Maximum players').fill('5');
	await expect(count(page, 'Best with', 6)).toBeDisabled();
	await count(page, 'Best with', 4).click();
	await count(page, 'Best with', 5).click();
	await count(page, 'Not great with', 1).click();
	await count(page, 'Not great with', 5).click();
	await page.getByRole('button', { name: 'Add game' }).click();
	await expect(page).toHaveURL(/\/games\/\d+$/);
	const [created] = (await restOk(key, 'GET', '/games?text=Wingspan')).games;
	expect(created).toMatchObject({ minPlayers: 1, maxPlayers: 5, bestPlayers: [4], poorPlayers: [1, 5] });
	await expect(detail(page)).toContainText('Best with 4, not great with 1 or 5');
	expect((await restOk(key, 'GET', `/games/${created.id}`)).estimated).toEqual([]);
});

test('without a change the lists including “estimated” and saved numbers above 8 are kept', async ({
	page
}) => {
	const key = await account(page);
	const game = await newGame(key, await newLocation(key, 'Home'), {
		title: 'Big group',
		bestPlayers: [3, 12],
		poorPlayers: [10],
		estimated: ['bestPlayers']
	});
	await page.goto(`/games/${game.id}/edit`);
	// Without a known player count every number can be chosen, and the numbers above 8 are visible.
	await expect(counts(page, 'Best with').getByRole('button')).toHaveCount(10);
	for (const n of [1, 8, 10, 12]) await expect(count(page, 'Best with', n)).toBeEnabled();
	await expect(count(page, 'Best with', 12)).toHaveAttribute('aria-pressed', 'true');
	await expect(count(page, 'Not great with', 10)).toHaveAttribute('aria-pressed', 'true');
	for (const n of [9, 11]) await expect(count(page, 'Best with', n)).toHaveCount(0);

	await page.getByLabel('Note').fill('Only the note');
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(page).toHaveURL(`/games/${game.id}`);
	expect(await restOk(key, 'GET', `/games/${game.id}`)).toMatchObject({
		bestPlayers: [3, 12],
		poorPlayers: [10],
		note: 'Only the note',
		estimated: ['bestPlayers']
	});
});

test('numbers outside the player count report the error at the list, the inputs stay', async ({ page }) => {
	await page.setViewportSize(phone);
	const key = await account(page);
	const game = await newGame(key, await newLocation(key, 'Home'), {
		title: 'Azul',
		bestPlayers: [3, 12],
		poorPlayers: [1]
	});
	await page.goto(`/games/${game.id}/edit`);
	await page.getByLabel('Maximum players').fill('4');
	// The chosen 12 stays available, so that it can be deselected; the free 9 does not.
	await expect(count(page, 'Best with', 12)).toBeEnabled();
	await expect(count(page, 'Best with', 9)).toHaveCount(0);
	await expect(count(page, 'Best with', 5)).toBeDisabled();
	await page.getByRole('button', { name: 'Save' }).click();

	const best = counts(page, 'Best with');
	await expect(best).toBeFocused();
	await expect(best).toHaveAccessibleDescription('12 doesn’t fit “Best with”: the game allows at most 4 players.');
	await expect(page.getByLabel('Maximum players')).toHaveValue('4');
	await expect(count(page, 'Best with', 12)).toHaveAttribute('aria-pressed', 'true');
	expect((await restOk(key, 'GET', `/games/${game.id}`)).bestPlayers).toEqual([3, 12]);

	await count(page, 'Best with', 12).click();
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(page).toHaveURL(`/games/${game.id}`);
	expect(await restOk(key, 'GET', `/games/${game.id}`)).toMatchObject({
		maxPlayers: 4,
		bestPlayers: [3],
		poorPlayers: [1]
	});
});

test('at 320 px the form wraps the player counts without scrolling sideways, with large tap targets', async ({
	page
}) => {
	await page.setViewportSize({ width: 320, height: 700 });
	const key = await account(page);
	const game = await newGame(key, await newLocation(key, 'Home'), {
		title: 'Big group',
		bestPlayers: [3, 12, 99],
		poorPlayers: [10, 11]
	});
	await page.goto(`/games/${game.id}/edit`);
	await page.waitForLoadState('networkidle');
	expect(
		await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
	).toBeLessThanOrEqual(0);
	for (const list of ['Best with', 'Not great with']) {
		const buttons = await counts(page, list).getByRole('button').all();
		expect(buttons).toHaveLength(12);
		for (const button of buttons) {
			const box = (await button.boundingBox())!;
			expect(box.width).toBeGreaterThanOrEqual(44);
			expect(box.height).toBeGreaterThanOrEqual(44);
			expect(box.x + box.width).toBeLessThanOrEqual(320);
		}
	}
});

test('the preview in the form follows title, categories, motif and colour immediately, without anything shifting', async ({ page }) => {
	const key = await account(page);
	const game = await newGame(key, await newLocation(key), { title: 'Azul' });
	for (const width of [390, 1280]) {
		await page.setViewportSize({ width, height: 800 });
		await page.goto(`/games/${game.id}/edit`);
		await page.getByText('Picture and poster').click();
		// On a phone in its group, from 720 px beside the form.
		const preview = page.getByTestId('preview').filter({ visible: true });
		const look = () => preview.locator('svg').evaluate((svg) => svg.outerHTML);
		const height = () => page.evaluate(() => document.documentElement.scrollHeight);
		const plain = await look();
		await field(page).fill('Dice game');
		await page.keyboard.press('Enter');
		await expect.poll(look).not.toBe(plain);
		// The chip of the category takes its space; after that nothing shifts any more.
		const before = await height();
		const seen = [await look()];
		const changed = async () => {
			await expect.poll(look).not.toBe(seen.at(-1));
			seen.push(await look());
			expect(await height()).toBe(before);
		};
		await page.getByLabel('Title').fill('Azul, the summer pavilion');
		await changed();
		await page.getByLabel('Motif').selectOption('Train');
		await changed();
		await page.getByRole('radio', { name: 'Night blue' }).check();
		await changed();
		expect(seen.at(-1)).toContain('#1D3170');
		// A picture of your own pushes away nothing that is above it.
		const tops = () =>
			page.evaluate(() =>
				[...document.querySelectorAll<HTMLElement>('select, input:not([type=hidden])')].map(
					(node) => node.getBoundingClientRect().top + scrollY
				)
			);
		const above = await tops();
		await page.getByLabel('Your own picture (optional)').setInputFiles({ name: 'a.jpg', mimeType: 'image/jpeg', buffer: await photo(400, 300, 1) });
		await expect(page.getByText('With your own picture, the poster only sets the colours.')).toBeVisible();
		const last = await page.getByLabel('Your own picture (optional)').evaluate((node) =>
			[...document.querySelectorAll('select, input:not([type=hidden])')].indexOf(node)
		);
		expect((await tops()).slice(0, last + 1)).toEqual(above.slice(0, last + 1));
		await page.getByRole('button', { name: 'Discard choice' }).click();
		// The preview is visible beside the motif, from 720 px on along the whole form.
		await page.getByLabel('Motif').scrollIntoViewIfNeeded();
		await expect(preview.locator('svg')).toBeInViewport({ ratio: 0.9 });
	}
	// Once saved, exactly this poster is the result.
	const last = await page.getByTestId('preview').filter({ visible: true }).locator('svg').evaluate((svg) => svg.outerHTML);
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(detail(page)).toBeVisible();
	expect(await detail(page).locator('article svg').first().evaluate((svg) => svg.outerHTML)).toBe(last);
});

test('two tabs: saving an older form undoes neither locations nor details changed in the meantime', async ({ page, context }) => {
	const key = await account(page);
	const [home, cellar, attic] = [await newLocation(key, 'Home'), await newLocation(key, 'Cellar'), await newLocation(key, 'Attic')];
	const game = await newGame(key, home, { title: 'Azul', minPlayers: 2, maxPlayers: 4, tags: ['Tiles'], estimated: ['minPlayers', 'maxPlayers'] });
	await page.goto(`/games/${game.id}/edit`);

	const other = await context.newPage();
	await other.goto(`/games/${game.id}/edit`);
	await other.getByRole('group', { name: 'Locations' }).getByRole('button', { name: 'Cellar' }).click();
	await other.getByLabel('Maximum players').fill('5');
	await other.getByRole('button', { name: 'Save' }).click();
	await expect(toast(other, 'Saved.')).toBeVisible();
	await restOk(key, 'PATCH', `/games/${game.id}`, { tags: ['Tiles', 'Abstract'] });

	await page.getByRole('group', { name: 'Locations' }).getByRole('button', { name: 'Attic' }).click();
	// Once rejected, the form still knows what it was opened with.
	await page.getByLabel('Title').fill(' ');
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(page.getByLabel('Title')).toBeFocused();
	await page.getByLabel('Title').fill('Azul Mini');
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(toast(page, 'Saved.')).toBeVisible();
	expect(await restOk(key, 'GET', `/games/${game.id}`)).toMatchObject({
		title: 'Azul Mini',
		locationIds: [home, cellar, attic],
		maxPlayers: 5,
		tags: ['Tiles', 'Abstract'],
		estimated: ['minPlayers']
	});
});

test('two tabs: if both changes do not go together, the form shows what is stored and can be put right', async ({ page }) => {
	const key = await account(page);
	const home = await newLocation(key, 'Home');
	const game = await newGame(key, home, { title: 'Azul', minPlayers: 2, maxPlayers: 4 });
	await page.goto(`/games/${game.id}/edit`);
	// Also a location that did not exist when the form was opened.
	const cellar = await newLocation(key, 'Cellar');
	await restOk(key, 'PATCH', `/games/${game.id}`, { minPlayers: 5, maxPlayers: 6, locationIds: [home, cellar], tags: ['Party'] });

	await page.getByLabel('Maximum players').fill('3');
	await page.getByRole('combobox', { name: 'Tags' }).fill('Solo');
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(page.getByLabel('Minimum players')).toHaveValue('5');
	await expect(page.getByLabel('Maximum players')).toHaveValue('3');
	await expect(page.getByRole('button', { name: 'Remove Party' })).toBeVisible();
	await expect(page.getByRole('button', { name: 'Remove Solo' })).toBeVisible();
	await expect(page.getByRole('group', { name: 'Locations' }).getByRole('button', { name: 'Cellar' })).toHaveAttribute('aria-pressed', 'true');
	await page.getByLabel('Minimum players').fill('2');
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(toast(page, 'Saved.')).toBeVisible();
	expect(await restOk(key, 'GET', `/games/${game.id}`)).toMatchObject({ minPlayers: 2, maxPlayers: 3, locationIds: [home, cellar], tags: ['Party', 'Solo'] });
});

for (const reload of [false, true]) {
	test(`if the answer to a save got lost, saving again${reload ? ' after a reload' : ''} takes back what the person has undone since`, async ({ page }) => {
		const key = await account(page);
		const game = await newGame(key, await newLocation(key), { title: 'Azul', tags: ['Tiles'] });
		await page.goto(`/games/${game.id}/edit`);
		await page.getByLabel('Title').fill('Azul Mini');
		await page.getByRole('combobox', { name: 'Tags' }).fill('Solo');
		await page.getByRole('combobox', { name: 'Tags' }).press('Enter');
		await page.getByLabel('Note').fill('Borrowed');
		await page.route(/\/games\/\d+\/edit/, async (route) => {
			if (route.request().method() !== 'POST') return route.fallback();
			await route.fetch({ maxRedirects: 0 });
			await route.abort();
		});
		await page.getByRole('button', { name: 'Save' }).click();
		await expect(page.getByText('That didn’t work.')).toBeVisible();
		expect(await restOk(key, 'GET', `/games/${game.id}`)).toMatchObject({ title: 'Azul Mini', tags: ['Tiles', 'Solo'], note: 'Borrowed' });
		await page.unroute(/\/games\/\d+\/edit/);
		if (reload) {
			await page.reload();
			await expect(page.getByText('Your entries are still here.')).toBeVisible();
		}
		await page.getByLabel('Title').fill('Azul');
		await page.getByRole('button', { name: 'Remove Solo' }).click();
		await page.getByLabel('Note').fill('');
		await page.getByRole('button', { name: 'Save' }).click();
		await expect(toast(page, 'Saved.')).toBeVisible();
		expect(await restOk(key, 'GET', `/games/${game.id}`)).toMatchObject({ title: 'Azul', tags: ['Tiles'], note: null });
	});
}

test('tags and explainers that nobody can see, from earlier: the form says what to do, at 320 px by touch and keyboard', async ({ page }) => {
	const key = await account(page);
	const game = await newGame(key, await newLocation(key), { title: 'Azul', tags: ['Tiles', 'Old'], newExplainers: ['Ghost'] });
	const blank = '\u2800';
	withDb((db) => {
		const { account_id: owner } = db.prepare('SELECT account_id FROM games WHERE id = ?').get(game.id) as { account_id: number };
		db.prepare("UPDATE tags SET name = ?, name_key = ? WHERE account_id = ? AND name = 'Old'").run(blank, blank, owner);
		db.prepare("UPDATE players SET name = ?, name_key = ? WHERE account_id = ? AND name = 'Ghost'").run(blank, blank, owner);
	});
	await page.setViewportSize({ width: 320, height: 700 });
	await page.goto(`/games/${game.id}/edit`);
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(page.getByRole('combobox', { name: 'Tags' })).toBeFocused();
	await expect(page.getByRole('combobox', { name: 'Tags' })).toHaveAccessibleDescription(/Remove the entry “nothing visible”/);
	const chips = page.getByRole('button', { name: /^Remove .*nothing visible/ });
	await expect(chips.first()).toBeInViewport();
	const box = (await chips.first().boundingBox())!;
	expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
	// The keyboard reaches it from the field that has the focus.
	await page.keyboard.press('Shift+Tab');
	await expect(chips.first()).toBeFocused();
	await page.keyboard.press('Enter');
	await expect(page.getByRole('button', { name: 'Remove Tiles' })).toBeVisible();
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(page.getByRole('combobox', { name: 'Who can explain the rules?' })).toBeFocused();
	await expect(chips).toHaveCount(1);
	await chips.click();
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(toast(page, 'Saved.')).toBeVisible();
	expect(await restOk(key, 'GET', `/games/${game.id}`)).toMatchObject({ tags: ['Tiles'], explainerIds: [] });
});

test('if the game is gone in the meantime, the form says so and keeps the inputs', async ({ page }) => {
	const key = await account(page);
	const game = await newGame(key, await newLocation(key), { title: 'Azul' });
	await page.goto(`/games/${game.id}/edit`);
	withDb((db) => db.prepare('DELETE FROM games WHERE id = ?').run(game.id));
	await page.getByLabel('Title').fill('Azul Mini');
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(page.getByRole('alert')).toHaveText('This game doesn’t exist.');
	await expect(page.getByLabel('Title')).toHaveValue('Azul Mini');
});

test('the way back leads to where the game was opened: Stats, its full list and the archive', async ({ page }) => {
	const key = await account(page);
	const home = await newLocation(key, 'Home');
	for (let index = 1; index <= 7; index += 1) {
		const game = await newGame(key, home, { title: `Game ${index}`, maxMinutes: 45 });
		await restOk(key, 'POST', '/plays', { gameId: game.id }, 201);
		if (index === 7) await restOk(key, 'POST', `/games/${game.id}/archive`);
	}
	const ways: [string, (page: Page) => Promise<unknown>][] = [
		['arrow', close],
		['Escape', (page) => page.keyboard.press('Escape')],
		['history', (page) => page.goBack()]
	];
	for (const [start, title] of [['/stats', 'Game 1'], ['/stats?list=most', 'Game 2'], ['/more/archive', 'Game 7']] as const) {
		for (const [name, leave] of ways) {
			await page.goto('/diary');
			await page.goto(start);
			const scope = start.includes('?') ? page.getByRole('dialog') : page.getByRole('main');
			await scope.getByRole('link', { name: new RegExp(title) }).first().click();
			await expect(detail(page).getByRole('heading', { name: title })).toBeVisible();
			await leave(page);
			await expect(page, `${start} by ${name}`).toHaveURL(start);
			await expect(page.getByRole('heading', { name: title, level: 2 })).toHaveCount(0);
			// One step back leaves it: nothing has been added to the history.
			await page.goBack();
			await expect(page, `${start} by ${name}`).toHaveURL('/diary');
		}
	}
});

test('the way back survives editing the game, and a reload leads to the collection', async ({ page }) => {
	const key = await account(page);
	const game = await newGame(key, await newLocation(key, 'Home'), { title: 'Azul' });
	await restOk(key, 'POST', '/plays', { gameId: game.id }, 201);
	const open = async () => {
		await page.goto('/stats');
		await page.getByRole('main').getByRole('link', { name: /Azul/ }).first().click();
		await expect(detail(page)).toBeVisible();
	};
	await open();
	await detail(page).getByRole('link', { name: 'Edit', exact: true }).click();
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(detail(page)).toBeVisible();
	await close(page);
	await expect(page).toHaveURL('/stats');

	await open();
	await page.reload();
	await close(page);
	await expect(page).toHaveURL('/games');

	// Opened from the collection afterwards, Stats is forgotten.
	await page.getByRole('link', { name: /Azul/ }).first().click();
	await expect(detail(page)).toBeVisible();
	await close(page);
	await expect(page).toHaveURL('/games');
});

test('Close keeps the filters and goes back in the history, so that “Back” does not seem to do nothing afterwards', async ({ page }) => {
	const key = await account(page);
	await newGame(key, await newLocation(key), { title: 'Azul', maxMinutes: 45 });
	await page.setViewportSize(desktop);
	await page.goto('/more');
	await page.getByRole('navigation', { name: 'Sections' }).getByRole('link', { name: 'Games' }).click();
	await choose(page, 'How much time do you have?', '1 hr');
	await expect(page).toHaveURL('/games?minutes=60');
	await page.getByRole('link', { name: /Azul/ }).click();
	await expect(page).toHaveURL(/\/games\/\d+\?minutes=60$/);
	const button = (await detail(page).getByRole('link', { name: 'Back', exact: true }).boundingBox())!;
	expect(Math.min(button.width, button.height)).toBeGreaterThanOrEqual(44);
	await close(page);
	await expect(page).toHaveURL('/games?minutes=60');
	await expect(page.getByRole('radio', { name: '1 hr' })).toBeChecked();
	// One entry for the list, not two: Back leaves it and does not stop at the same view.
	await page.goBack();
	await expect(page).toHaveURL('/more');
});

test('without a session not even __data.json gives any data', async ({ request }) => {
	const key = keyFor('games-data');
	const game = await newGame(key, await newLocation(key, 'Secret place'), { title: 'Secret title' });
	for (const path of ['/games', `/games/${game.id}`, `/games/${game.id}/edit`]) {
		const response = await request.get(`${path}/__data.json`, { maxRedirects: 0 });
		// For data requests SvelteKit wraps the redirect from `handle` in JSON; there is nothing more in it.
		expect(await response.json()).toEqual({
			type: 'redirect',
			status: 303,
			location: `/auth/login?next=${encodeURIComponent(path)}`
		});
	}
});

test('the search is in the bar, entry and filters are below each other, from 1100 px beside each other', async ({ page }) => {
	const key = await account(page);
	await newGame(key, await newLocation(key), { title: 'Azul' });
	await page.goto('/games');
	const box = async (width: number) => {
		await page.setViewportSize({ width, height: 800 });
		return {
			ask: (await page.getByRole('button', { name: 'What shall we play?' }).boundingBox())!,
			players: (await page.getByRole('group', { name: 'How many players?' }).boundingBox())!,
			search: (await page.getByRole('searchbox').boundingBox())!
		};
	};
	for (const width of [320, 390, 768, 1099]) {
		const { ask, players, search } = await box(width);
		expect(ask.y, String(width)).toBeGreaterThanOrEqual(search.y + search.height);
		expect(players.y, String(width)).toBeGreaterThanOrEqual(ask.y + ask.height);
	}
	const { ask, players, search } = await box(1100);
	expect(players.x).toBeGreaterThanOrEqual(ask.x + ask.width);
	expect(ask.y).toBeGreaterThanOrEqual(search.y + search.height);
});

test.describe('on a phone', () => {
	test.use({ isMobile: true, hasTouch: true, viewport: { width: 390, height: 800 } });

	test('searching works in the middle of a long collection, and the matches start right below the bar', async ({ page }) => {
		const key = await account(page);
		await newLocation(key, 'Home');
		const rows = Array.from({ length: 60 }, (_, i) => ({ title: `Game ${i + 10}`, location: 'Home', maxMinutes: 45 }));
		await restOk(key, 'POST', '/games/import', { dryRun: false, rows });
		await page.goto('/games');
		await page.evaluate(() => scrollTo(0, 4000));
		const search = page.getByRole('searchbox');
		await expect(search).toBeInViewport({ ratio: 1 });
		await search.fill('Game 1');
		const first = page.getByRole('link', { name: /Game 10/ });
		await expect(page.getByRole('link', { name: /Game 2/ })).toHaveCount(0);
		await expect(first).toBeInViewport({ ratio: 0.5 });
		const field = (await search.boundingBox())!;
		expect((await first.boundingBox())!.y).toBeGreaterThanOrEqual(field.y + field.height);
	});

	test('the bar of a game names it once its heading has scrolled away', async ({ page }) => {
		const key = await account(page);
		const azul = await newGame(key, await newLocation(key), { title: 'Azul', note: 'Long\n'.repeat(60) });
		await page.goto(`/games/${azul.id}`);
		const reminder = detail(page).locator('span[aria-hidden]').filter({ hasText: /^Azul$/ });
		await expect(detail(page).getByRole('heading', { name: 'Azul' })).toBeVisible();
		await expect(reminder).toBeHidden();
		await page.mouse.move(200, 500);
		// The note makes the opened part long enough to scroll past the heading.
		await part(page, 'About');
		await detail(page).getByRole('heading', { name: 'Location' }).scrollIntoViewIfNeeded();
		await expect(reminder).toBeVisible();
		await expect(detail(page).getByRole('link', { name: 'Back', exact: true })).toBeInViewport({ ratio: 1 });
	});
});

test('if the server fails while saving, the inputs stay', async ({ page }) => {
	const key = await account(page);
	await newLocation(key, 'Home');
	await page.goto('/games/new');
	await page.getByLabel('Title').fill('Azul');
	await page.route('**/games/new**', (route) =>
		route.request().method() === 'POST' ? route.abort() : route.continue()
	);
	await page.getByRole('button', { name: 'Add game' }).click();
	await expect(page.getByRole('alert')).toContainText('That didn’t work');
	await expect(page.getByLabel('Title')).toHaveValue('Azul');
});

test('other people’s games do not exist, not even for changing', async ({ page }) => {
	const foreign = keyFor('games-stranger');
	const game = await newGame(foreign, await newLocation(foreign), { title: 'Secret' });
	const key = await account(page);
	const own = await newLocation(key, 'Home');
	expect((await page.goto(`/games/${game.id}`))!.status()).toBe(404);
	expect((await page.goto(`/games/${game.id}/edit`))!.status()).toBe(404);
	expect((await page.goto('/games/abc'))!.status()).toBe(404);
	for (const action of ['move', 'confirm', 'archive', 'delete']) {
		const response = await page.request.post(`/games/${game.id}?/${action}`, {
			headers: { origin: app },
			form: { locationId: String(own), field: 'categories' },
			maxRedirects: 0
		});
		expect(response.status(), action).toBe(404);
	}
	expect((await restOk(foreign, 'GET', `/games/${game.id}`)).title).toBe('Secret');
});

test('“What shall we play?” is the area at the top with three posters', async ({ page }) => {
	const key = await account(page);
	const home = await newLocation(key);
	await newGame(key, home, { title: 'Azul', motif: 'tiles' });
	await page.setViewportSize(desktop);
	await page.goto('/games');
	const ask = page.getByRole('button', { name: 'What shall we play?' });
	await expect(ask).toHaveCSS('background-color', 'rgb(210, 43, 69)');
	const posters = ask.locator('svg');
	// One own game, plus fixed examples.
	await expect(posters).toHaveCount(3);
	await expect(ask).toContainText('One game that suits your evening');
	await expect(ask).not.toContainText(/today|tonight/i);
	const own = await page.getByRole('link', { name: /Azul/ }).locator('svg').innerHTML();
	expect(await posters.first().innerHTML()).toBe(own);
});

test('two posters side by side on a phone, six on a computer; all facts are below them', async ({ page }) => {
	const key = await account(page);
	const home = await newLocation(key, 'Home');
	const second = await newLocation(key, 'Holiday flat on the Baltic coast');
	const common = { minPlayers: 2, maxPlayers: 5, maxMinutes: 45, bestPlayers: [5] };
	for (const title of ['Azul', 'Catan', 'Dixit', 'Hanabi', 'Kingdomino', 'Muffin Time']) await newGame(key, home, { title, ...common });
	await newGame(key, second, { title: 'Donaudampfschifffahrtsgesellschaftskapitänspatent', ...common });
	await page.goto('/games?players=5');
	const tiles = gameTiles(page, '30 to 60 min');
	await expect(tiles).toHaveCount(7);
	for (const [width, columns] of [[320, 2], [390, 2], [719, 2], [768, 4], [1280, 6]] as const) {
		await page.setViewportSize({ width, height: 800 });
		const boxes = await Promise.all((await tiles.all()).map(async (tile) => (await tile.boundingBox())!));
		expect(boxes.filter(({ y }) => y === boxes[0].y), String(width)).toHaveLength(columns);
		for (const tile of await tiles.all()) {
			const picture = (await tile.locator('svg').boundingBox())!;
			expect(picture.height / picture.width).toBeCloseTo(4 / 3, 2);
			const texts = await tile.locator('b, .facts, .advice').all();
			expect(texts.length).toBeGreaterThanOrEqual(3);
			for (const text of texts) expect((await text.boundingBox())!.y).toBeGreaterThanOrEqual(picture.y + picture.height);
		}
		expect(
			await page.evaluate(() => document.documentElement.scrollWidth - document.body.getBoundingClientRect().width)
		).toBeLessThanOrEqual(0);
		for (const label of await page.locator('fieldset label').all()) {
			expect((await label.boundingBox())!.width).toBeGreaterThanOrEqual(44);
		}
	}
	const far = page.getByRole('link', { name: /Donaudampf/ });
	await expect(far).toContainText('2–5 players, up to 45 min');
	await expect(far).toContainText('Best with five');
	await expect(far).toContainText('Location: Holiday flat on the Baltic coast');
});

test('with 100 games the browser draws only what is visible; the places are fixed all the same', async ({ page }) => {
	const key = await account(page);
	await newLocation(key, 'Home');
	const rows = Array.from({ length: 100 }, (_, i) => ({ title: `Game ${i + 100}`, location: 'Home', maxMinutes: 45 }));
	await restOk(key, 'POST', '/games/import', { dryRun: false, rows });
	await page.setViewportSize(phone);
	await page.goto('/games');
	const tiles = gameTiles(page, '30 to 60 min');
	await expect(tiles).toHaveCount(100);
	const drawn = () =>
		tiles
			.locator('svg')
			.evaluateAll((all) => all.filter((svg) => svg.checkVisibility({ contentVisibilityAuto: true })).length);
	await expect.poll(drawn).toBeLessThan(20);
	expect(await drawn()).toBeGreaterThan(0);
	// Even a poster that was never drawn already has its size: the page does not get longer while scrolling.
	const height = () => page.evaluate(() => document.documentElement.scrollHeight);
	const before = await height();
	await tiles.last().scrollIntoViewIfNeeded();
	await expect(tiles.last().locator('svg')).toBeInViewport();
	expect(await height()).toBe(before);
	// The search also finds what was never visible.
	await page.getByRole('searchbox').fill('187');
	await expect(tiles).toHaveCount(1);
	await expect(tiles).toContainText('Game 187');
});

test('further details: filled in through the form, shown on the page of the game, empty ones take up no space', async ({ page }) => {
	await page.setViewportSize(phone);
	const key = await account(page);
	const home = await newLocation(key, 'Home');
	await restOk(key, 'POST', '/players', { name: 'Anna' }, 201);
	const game = await newGame(key, home, { title: 'Wonders', complexity: 'light' });
	await page.goto(`/games/${game.id}`);
	for (const label of ['How it plays', 'Getting started', 'Age', 'Edition', 'BGG rating', 'Can explain it', 'Links']) {
		await expect(detail(page).getByText(label, { exact: true }), label).toHaveCount(0);
	}

	await page.goto(`/games/${game.id}/edit`);
	// The number replaces the level.
	await page.getByLabel('Number from 1 to 5').fill('2,27');
	await expect(page.getByText('Complexity: Medium, from the number')).toBeVisible();
	await expect(page.getByRole('group', { name: 'Complexity' })).toHaveCount(0);
	await expect(page.getByLabel('Mode', { exact: true })).toBeHidden();
	await page.getByText('How it plays').click();
	await page.getByLabel('Mode', { exact: true }).selectOption('Competitive');
	await page.getByRole('button', { name: 'Thinky' }).click();
	await page.getByText('Getting started').click();
	await page.getByLabel('Minutes to set up').fill('5');
	await page.getByLabel('Minutes to explain').fill('10');
	const explainers = page.getByRole('combobox', { name: 'Who can explain the rules?' });
	await explainers.pressSequentially('an');
	await page.getByRole('option', { name: 'Anna', exact: true }).click();
	await explainers.pressSequentially('Cem');
	await page.keyboard.press('Enter');
	await page.getByText('Description, edition and links').click();
	await page.getByLabel('Description').fill('Build a wonder of the world.');
	await page.getByLabel('Edition', { exact: true }).fill('Second Edition');
	await page.getByLabel('Year').fill('2020');
	await page.getByLabel('Minimum age').fill('10');
	await page.getByLabel('BoardGameGeek rating').fill('7.8');
	await page.getByLabel('Link to BoardGameGeek').fill('https://example.org/game');
	await page.getByLabel('Link to the rules').fill('https://example.org/rules.pdf');
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(toast(page, 'Saved.')).toBeVisible();
	await part(page, 'About');

	for (const text of [
		'Build a wonder of the world.',
		'Medium',
		'2.27 of 5',
		'Competitive, thinky',
		'5 min to set up, 10 min to explain',
		'From 10',
		'Second Edition, 2020',
		'Anna and Cem'
	]) {
		await expect(detail(page).getByText(text, { exact: true }), text).toBeVisible();
	}
	await expect(detail(page).getByText(/^7\.8, \w+ \d{4}$/)).toBeVisible();
	const rules = detail(page).getByRole('link', { name: 'Rules' });
	await expect(rules).toHaveAttribute('href', 'https://example.org/rules.pdf');
	await expect(rules).toHaveAttribute('rel', /noopener/);
});

test('a wrong link opens its group, shows the message at the field and keeps the inputs', async ({ page }) => {
	const key = await account(page);
	const home = await newLocation(key, 'Home');
	const game = await newGame(key, home, { title: 'Wonders' });
	await page.goto(`/games/${game.id}/edit`);
	await page.getByText('Description, edition and links').click();
	const link = page.getByLabel('Link to the rules');
	await link.fill('javascript:alert(1)');
	await page.getByText('Description, edition and links').click();
	await expect(link).toBeHidden();
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(page.getByText(/link to the rules must be a complete address/)).toBeVisible();
	await expect(link).toBeFocused();
	await expect(link).toHaveValue('javascript:alert(1)');
});

test('estimated further details can be confirmed like the others', async ({ page }) => {
	const key = await account(page);
	const home = await newLocation(key, 'Home');
	const game = await newGame(key, home, { title: 'Wonders', mode: 'teams', feel: ['tense'], estimated: ['mode', 'feel'] });
	await page.goto(`/games/${game.id}`);
	await part(page, 'About');
	await detail(page).getByRole('button', { name: 'Looks right: How it plays' }).click();
	await expect(detail(page).getByText('estimated')).toHaveCount(0);
	expect((await restOk(key, 'GET', `/games/${game.id}`)).estimated).toEqual([]);
});

test('expansions: added, changed, used in a play and deleted', async ({ page }) => {
	await page.setViewportSize(phone);
	const key = await account(page);
	const home = await newLocation(key, 'Home');
	const game = await newGame(key, home, { title: 'Wonders', maxMinutes: 45 });
	await newGame(key, home, { title: 'Azul' });
	await page.goto(`/games/${game.id}?minutes=60`);
	await part(page, 'Expansions');
	await detail(page).getByRole('link', { name: 'Add expansion' }).click();
	await page.getByRole('button', { name: 'Add expansion' }).click();
	await expect(page.getByText('Enter a name.')).toBeVisible();
	await expect(page.getByLabel('Name')).toBeFocused();
	await page.getByLabel('Name').fill('Leaders');
	await page.getByLabel('Maximum players').fill('8');
	await page.getByRole('button', { name: 'Add expansion' }).click();
	await expect(toast(page, '“Leaders” added.')).toBeVisible();
	await expect(page).toHaveURL(`/games/${game.id}?minutes=60`);
	const list = detail(page).getByRole('list', { name: 'Expansions' });
	await expect(list).toContainText('up to 8 players');

	await list.getByRole('link', { name: 'Edit: Leaders' }).click();
	await page.getByLabel('Year').fill('2021');
	await page.getByLabel('Link to the rules').fill('https://example.org/rules');
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(list).toContainText('2021, up to 8 players');
	await expect(list.getByRole('link', { name: 'Rules: Leaders' })).toHaveAttribute('href', 'https://example.org/rules');

	await detail(page).getByRole('link', { name: 'Log a play' }).click();
	const sheet = page.getByRole('dialog', { name: 'Log a play' });
	const used = sheet.getByRole('group', { name: 'Which expansions?' });
	await used.getByRole('button', { name: 'Leaders' }).click();
	// Another game does not offer them, and the choice does not come back by itself.
	await sheet.getByLabel('Game').selectOption('Azul');
	await expect(used).toHaveCount(0);
	await sheet.getByLabel('Game').selectOption('Wonders');
	await expect(used.getByRole('button', { name: 'Leaders' })).toHaveAttribute('aria-pressed', 'false');
	await used.getByRole('button', { name: 'Leaders' }).click();
	await sheet.getByRole('button', { name: 'Log a play' }).click();
	await expect(toast(page, 'Play logged')).toBeVisible();
	const [play] = (await restOk(key, 'GET', '/plays')).plays;
	expect(play.expansions).toMatchObject([{ name: 'Leaders' }]);

	await page.goto(`/diary/${play.id}`);
	const edit = page.getByRole('dialog', { name: 'Edit play' });
	await expect(edit.getByRole('button', { name: 'Leaders' })).toHaveAttribute('aria-pressed', 'true');
	await edit.getByRole('button', { name: 'Cancel' }).click();
	await expect(page.getByText('plus Leaders')).toBeVisible();

	await page.goto(`/games/${game.id}`);
	await expect(detail(page)).toContainText('plus Leaders');
	await list.getByRole('link', { name: 'Edit: Leaders' }).click();
	await page.getByRole('button', { name: 'Delete' }).click();
	await page.getByRole('button', { name: 'Yes, delete' }).click();
	await expect(toast(page, '“Leaders” has been deleted.')).toBeVisible();
	await expect(list).toHaveCount(0);
	await expect(detail(page)).toContainText('plus Leaders');
});

test('other people’s expansions do not exist, and neither do those of another game', async ({ page }) => {
	const key = await account(page);
	const home = await newLocation(key, 'Home');
	const mine = await newGame(key, home, { title: 'Mine' });
	const other = await newGame(key, home, { title: 'Other', expansions: [{ name: 'Leaders' }] });
	const strange = keyFor(unique('games-strange').replace(' ', '-'));
	const foreign = await newGame(strange, await newLocation(strange), { expansions: [{ name: 'Secret' }] });
	for (const path of [
		`/games/${mine.id}/expansions/${other.expansions[0].id}`,
		`/games/${mine.id}/expansions/${foreign.expansions[0].id}`,
		`/games/${foreign.id}/expansions/${foreign.expansions[0].id}`,
		`/games/${foreign.id}/expansions/new`
	]) {
		expect((await page.goto(path))?.status(), path).toBe(404);
		await expect(page.getByText('Secret')).toHaveCount(0);
		const posted = await page.request.post(`${path}${path.endsWith('new') ? '' : '?/delete'}`, {
			headers: { origin: new URL(page.url()).origin },
			form: { name: 'X' }
		});
		expect(posted.status(), path).toBe(404);
	}
	expect((await restOk(strange, 'GET', `/games/${foreign.id}`)).expansions).toHaveLength(1);
	expect((await restOk(key, 'GET', `/games/${other.id}`)).expansions).toHaveLength(1);
});

const field = (page: Page) => page.getByRole('combobox', { name: 'Categories' });
/** A suggestion; the lists of the other fields have options too. */
const option = (page: Page, filter: { name?: string } = {}) =>
	page.getByRole('listbox', { name: /^Suggestions/ }).getByRole('option', filter);
const chips = (page: Page) => page.getByRole('list', { name: 'Categories' }).getByRole('button');

test('categories with the keyboard: find, create, remove; upper and lower case make no second one', async ({ page }) => {
	const key = await account(page);
	const home = await newLocation(key, 'Home');
	await newGame(key, home, { title: 'Other', categories: ['Drafting'] });
	const game = await newGame(key, home, { title: 'Wonders', categories: ['Family'], estimated: ['categories'] });
	await page.goto(`/games/${game.id}/edit`);
	await expect(chips(page)).toHaveText(['Family']);
	await expect(field(page)).toHaveAttribute('aria-expanded', 'false');

	await field(page).pressSequentially('DRA');
	await expect(option(page)).toHaveText(['Drafting', 'Create “DRA”']);
	await expect(option(page, { name: 'Drafting' })).toHaveAttribute('aria-selected', 'true');
	await page.keyboard.press('Enter');
	await expect(chips(page)).toHaveText(['Family', 'Drafting']);
	await expect(field(page)).toHaveValue('');
	await expect(field(page)).toBeFocused();

	// The second suggestion, with the arrow key: “Strategy” begins with the text and comes before “Abstract”.
	await field(page).pressSequentially('stra');
	await page.keyboard.press('ArrowDown');
	await page.keyboard.press('Enter');
	await expect(chips(page)).toHaveText(['Family', 'Drafting', 'Abstract']);
	await page.keyboard.press('Backspace');
	await expect(chips(page)).toHaveText(['Family', 'Drafting']);

	// Already chosen, in another spelling: nothing to choose, nothing twice.
	await field(page).pressSequentially('family');
	await expect(option(page)).toHaveCount(0);
	await page.keyboard.press('Enter');
	await expect(chips(page)).toHaveText(['Family', 'Drafting']);

	// A comma takes an entry too; Escape only closes the list.
	await field(page).pressSequentially('Ancient times,Card');
	await expect(chips(page)).toHaveText(['Family', 'Drafting', 'Ancient times']);
	await page.keyboard.press('Escape');
	await expect(page.getByRole('listbox')).toBeHidden();
	await expect(field(page)).toHaveValue('Card');

	await page.getByRole('button', { name: 'Remove Family' }).click();
	await expect(page.getByRole('button', { name: 'Remove Drafting' })).toBeFocused();
	// Text still in the field goes along.
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(toast(page, 'Saved.')).toBeVisible();
	const saved = await restOk(key, 'GET', `/games/${game.id}`);
	expect(saved).toMatchObject({ categories: ['Drafting', 'Ancient times', 'Card'], estimated: [] });
	await expect(detail(page)).toContainText('Drafting, Ancient times, Card');
	const { categories } = await restOk(key, 'GET', '/categories');
	expect(categories.map(({ name }: { name: string }) => name)).toEqual(
		expect.arrayContaining(['Ancient times', 'Card', 'Drafting', 'Family'])
	);
});

test.describe('on a phone', () => {
	test.use({ hasTouch: true, viewport: { width: 320, height: 640 } });

	test('categories by touch: suggestions open on a tap, a new one can be created', async ({ page }) => {
		const key = await account(page);
		await newLocation(key, 'Home');
		await page.goto('/games/new');
		await page.getByLabel('Title').fill('Wonders');
		await field(page).tap();
		// The list every new account starts with.
		await expect(option(page)).toHaveText([
			'Abstract',
			'Children',
			'Customizable',
			'Family',
			'Party',
			'Strategy',
			'Thematic',
			'War'
		]);
		await option(page, { name: 'Family' }).tap();
		await expect(page.getByRole('listbox')).toBeHidden();
		await field(page).fill('Drafting');
		await option(page, { name: 'Create “Drafting”' }).tap();
		await expect(chips(page)).toHaveText(['Family', 'Drafting']);
		await page.getByRole('button', { name: 'Add game' }).tap();
		await expect(detail(page)).toContainText('Family, Drafting');
	});
});

test('if saving fails, categories stay, also one that was still in the field', async ({ page }) => {
	const key = await account(page);
	const home = await newLocation(key, 'Home');
	const game = await newGame(key, home, { title: 'Wonders' });
	await page.goto(`/games/${game.id}/edit`);
	await field(page).pressSequentially('Family,Draf');
	await page.route('**/edit*', (route) => (route.request().method() === 'POST' ? route.abort() : route.continue()));
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(page.getByText(/Your entries are still here/)).toBeVisible();
	// Pressing the button left the field, and that took it in.
	await expect(chips(page)).toHaveText(['Family', 'Draf']);
	await expect(field(page)).toHaveValue('');
	await page.reload();
	await expect(chips(page)).toHaveText(['Family', 'Draf']);
});

test('tags are a field of their own beside the categories, with a list of their own', async ({ page }) => {
	const key = await account(page);
	const home = await newLocation(key, 'Home');
	await newGame(key, home, { title: 'Other', tags: ['Drafting'] });
	const game = await newGame(key, home, { title: 'Wonders', categories: ['Family'] });
	await page.goto(`/games/${game.id}/edit`);
	const tags = page.getByRole('combobox', { name: 'Tags' });
	await tags.pressSequentially('fam');
	// Nothing from the list of the categories.
	await expect(option(page)).toHaveText(['Create “fam”']);
	await tags.fill('dra');
	await page.keyboard.press('Enter');
	await tags.pressSequentially('Ancient world');
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(toast(page, 'Saved.')).toBeVisible();
	expect(await restOk(key, 'GET', `/games/${game.id}`)).toMatchObject({ categories: ['Family'], tags: ['Drafting', 'Ancient world'] });
	await part(page, 'About');
	await expect(detail(page).getByText('Drafting, Ancient world')).toBeVisible();
});
