import { expect, test, type Page } from '../support/test';
import { brokenWords, extraLines, lineOnHover, underlines } from '../support/words';
import { app, keyFor, newGame, newLocation, restOk, signInAs, unique, withDb } from '../support/api';
import { todayInBerlin } from '../../src/lib/shared/dates';
import { addDays } from '../../src/lib/shared/key-life';

async function account(page: Page) {
	const user = unique('stats').replace(' ', '-');
	await signInAs(page.context(), user);
	return keyFor(user);
}

const list = (page: Page, name: string) => page.getByRole('region', { name });
const toast = (page: Page, text: string) => page.getByRole('status').filter({ hasText: text });
/** The calendar day this many days ago, counted from today in Berlin like in the app. */
const daysAgo = (days: number) => addDays(todayInBerlin(new Date()), -days);

/** Games `Game 01` to `Game n`; the first with 9 plays, then 8, 6, after that 3 and fewer. */
async function collection(key: string, n: number) {
	const home = await newLocation(key, 'Home');
	const counts = [9, 8, 6, 3, 3, ...Array(Math.max(n - 5, 0)).fill(1)];
	const games = [];
	for (let i = 0; i < n; i++) {
		const game = await newGame(key, home, { title: `Game ${String(i + 1).padStart(2, '0')}` });
		for (let k = 0; k < counts[i]; k++) {
			await restOk(key, 'POST', '/plays', { gameId: game.id, playedOn: daysAgo(10 + i + k) }, 201);
		}
		games.push(game);
	}
	return { home, games };
}

test('lists show five games, all on request, and a tap opens the details', async ({ page }) => {
	const key = await account(page);
	const { games } = await collection(key, 16);
	await page.goto('/stats');
	const often = list(page, 'Most played');
	const rows = often.getByRole('listitem');
	await expect(rows).toHaveCount(5);
	await expect(rows.first()).toContainText(/Rank 1.*Game\s+01.*9 plays/s);
	await expect(rows.nth(4)).toContainText(/4\..*Game\s+05.*3 plays/s);
	const bar = rows.nth(3).getByTestId('bar');
	// It grows to its length when the page opens.
	const share = () =>
		bar.evaluate((node) => node.firstElementChild!.getBoundingClientRect().width / node.getBoundingClientRect().width);
	await expect.poll(share).toBeGreaterThan(0.323);
	expect(await share()).toBeLessThan(0.343);

	const ago = list(page, 'Not played for a while');
	await expect(ago.getByRole('listitem').first()).toContainText(/1\..*Game\s+16.*25 days ago/s);

	await often.getByRole('link', { name: 'Show all 16 games' }).click();
	const sheet = page.getByRole('dialog', { name: 'Most played' });
	await expect(sheet.getByRole('listitem')).toHaveCount(16);
	await expect(sheet.getByRole('listitem').first()).toContainText(/1\..*Game\s+01.*9 plays/s);
	await sheet.getByRole('link', { name: /Game 03/ }).click();
	await expect(page).toHaveURL(`/games/${games[2].id}`);
	await expect(page.getByRole('dialog')).toContainText('6 plays, rank 3 of 16');
	// Back leads to the open list.
	await page.goBack();
	await expect(sheet.getByRole('listitem')).toHaveCount(16);
	await page.keyboard.press('Escape');
	await expect(page).toHaveURL('/stats');
	await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('who won: regular players by name with their recorded plays, guests and others’ plays left out', async ({ page }) => {
	const key = await account(page);
	const game = await newGame(key, await newLocation(key, 'Home'));
	const log = (body: object) => restOk(key, 'POST', '/plays', { gameId: game.id, ...body }, 201);
	await log({ newPlayers: ['Ben', 'Anna'] });
	await page.goto('/stats');
	await expect(list(page, 'Most played')).toBeVisible();
	await expect(list(page, 'Who won')).toHaveCount(0);
	await log({ newPlayers: ['Ben', 'Anna'], guests: ['Jonas'], winners: ['Ben'] });
	await log({ newPlayers: ['Ben'], guests: ['Jonas'], winners: ['Jonas'] });
	await page.reload();
	await expect(list(page, 'Who won').getByRole('listitem')).toHaveText([/^Anna\s*0 of 1$/, /^Ben\s*1 of 2$/]);
});

test('the most played game is shown large in its colours; whoever shares rank 1 keeps it in the list', async ({ page }) => {
	const key = await account(page);
	const home = await newLocation(key, 'Home');
	for (const [title, color, count] of [['Azul', 1, 2], ['Catan', 4, 2], ['Risk', 5, 1]] as const) {
		const game = await newGame(key, home, { title, color });
		for (let i = 0; i < count; i++) await restOk(key, 'POST', '/plays', { gameId: game.id, playedOn: daysAgo(1 + i) }, 201);
	}
	await page.goto('/stats');
	const rows = list(page, 'Most played').getByRole('listitem');
	await expect(rows).toHaveText([/Rank 1\s*Azul\s*2 plays/, /1\.\s*Catan\s*2 plays/, /3\.\s*Risk\s*1 play/]);
	const winner = rows.first().getByRole('link');
	expect(await winner.evaluate((node) => getComputedStyle(node).backgroundColor)).toBe('rgb(255, 207, 92)');
	expect((await winner.boundingBox())!.height).toBeGreaterThan(2 * (await rows.nth(1).boundingBox())!.height);
	// All rows have their poster, in the other lists too.
	for (const row of await page.getByRole('main').getByRole('listitem').all()) await expect(row.locator('svg')).toHaveCount(1);
	await winner.click();
	await expect(page.getByRole('dialog', { name: 'Azul' })).toBeVisible();
});

test('the title at rank 1 breaks no word without a hyphen; “Carcassonne” stays whole', async ({ page }) => {
	const key = await account(page);
	const home = await newLocation(key, 'Home');
	const game = await newGame(key, home, { title: 'Carcassonne' });
	await restOk(key, 'POST', '/plays', { gameId: game.id, playedOn: daysAgo(1) }, 201);
	const broken: string[] = [];
	for (const title of ['Carcassonne', 'Die Quacksalber von Quedlinburg', 'Heckmeck am Bratwurmeck', 'Scheibenwelt', 'Millionenstadt', 'Die Siedler von Catan', 'Mensch-ärgere-dich-nicht', 'Rock-Paper-Scissors Deluxe']) {
		await restOk(key, 'PATCH', `/games/${game.id}`, { title });
		await page.goto('/stats');
		await page.evaluate(() => document.fonts.ready);
		const heading = list(page, 'Most played').getByRole('listitem').first().locator('b');
		for (const width of [320, 360, 390, 412, 768, 1280]) {
			await page.setViewportSize({ width, height: 800 });
			for (const word of await brokenWords(heading)) broken.push(`${word} at ${width} px`);
			if (title.includes('-') && (await extraLines(heading)) > 0) broken.push(`${title} with too many lines at ${width} px`);
			if (title !== 'Carcassonne') continue;
			const lines = await heading.evaluate((node) => node.getBoundingClientRect().height / parseFloat(getComputedStyle(node).lineHeight));
			if (lines > 1.2) broken.push(`Carcassonne on two lines at ${width} px`);
		}
	}
	expect(broken).toEqual([]);
});

test('under the pointer the whole title is underlined, at rank 1 and in the rows', async ({ page }) => {
	const key = await account(page);
	const home = await newLocation(key, 'Home');
	for (const [title, count] of [['Die Quacksalber von Quedlinburg', 2], ['Mensch-ärgere-dich-nicht', 1]] as const) {
		const game = await newGame(key, home, { title });
		for (let i = 0; i < count; i++) await restOk(key, 'POST', '/plays', { gameId: game.id, playedOn: daysAgo(1 + i) }, 201);
	}
	await page.goto('/stats');
	const rows = list(page, 'Most played').getByRole('listitem');
	// On a phone some of the words at rank 1 are boxes of their own, on a computer none is.
	for (const width of [390, 1280]) {
		await page.setViewportSize({ width, height: 800 });
		for (const n of [0, 1]) {
			const link = rows.nth(n).getByRole('link');
			const title = link.locator('b');
			await page.mouse.move(0, 0);
			expect((await underlines(title)).flatMap(({ lines }) => lines)).toEqual([]);
			await link.hover();
			// Exactly one line under every piece, under the spaces too, and at rank 1 it is 2 px thick everywhere.
			const pieces = await underlines(title);
			expect(pieces).toEqual(pieces.map(({ text }) => ({ text, lines: [n === 0 ? '2px' : 'auto'] })));
		}
	}
});

test('the line under a title has no gap, between short and long words either', async ({ page }) => {
	const key = await account(page);
	const home = await newLocation(key, 'Home');
	// Without descenders; in the row there are words in running text beside one in a box of its own.
	for (const [title, count] of [['The House', 2], ['Carcassonne und Millionenstadt am Meer', 1]] as const) {
		const game = await newGame(key, home, { title });
		for (let i = 0; i < count; i++) await restOk(key, 'POST', '/plays', { gameId: game.id, playedOn: daysAgo(1 + i) }, 201);
	}
	await page.setViewportSize({ width: 700, height: 800 });
	await page.goto('/stats');
	await page.evaluate(() => document.fonts.ready);
	const rows = list(page, 'Most played').getByRole('listitem');
	expect(await lineOnHover(page, rows.nth(0).locator('b'))).toBe(2);
	const mixed = rows.nth(1).locator('b');
	expect(new Set(await mixed.locator('span').evaluateAll((nodes) => nodes.map((node) => getComputedStyle(node).display)))).toEqual(new Set(['inline', 'inline-block']));
	expect(await lineOnHover(page, mixed)).toBeGreaterThanOrEqual(1);
});

test('marking several games without a play together', async ({ page }) => {
	const key = await account(page);
	const home = await newLocation(key, 'Home');
	for (let i = 1; i <= 7; i++) await newGame(key, home, { title: `New ${i}` });
	await page.goto('/stats');
	const open = list(page, 'No play logged yet');
	await expect(open.getByRole('listitem')).toHaveCount(5);
	await open.getByRole('button', { name: 'Played before' }).click();
	await expect(open.getByRole('alert')).toHaveText('Select some games first.');

	await open.getByRole('checkbox', { name: 'New 1' }).check();
	await open.getByRole('checkbox', { name: 'New 2' }).check();
	await open.getByRole('button', { name: 'Never played' }).click();
	await expect(toast(page, '2 games: never played')).toBeVisible();
	await expect(list(page, 'Never played').getByRole('listitem')).toHaveText([/New\s+1/, /New\s+2/]);
	await expect(open.getByRole('checkbox', { name: 'New 1' })).toHaveCount(0);

	// In the sheet the selection from the list still applies.
	await open.getByRole('checkbox', { name: 'New 3' }).check();
	await newGame(key, home, { title: 'New 8' });
	await page.reload();
	await open.getByRole('checkbox', { name: 'New 3' }).check();
	await open.getByRole('link', { name: 'Show all 6 games' }).click();
	const sheet = page.getByRole('dialog', { name: 'No play logged yet' });
	await expect(sheet.getByRole('checkbox', { name: 'New 3' })).toBeChecked();
	await sheet.getByRole('checkbox', { name: 'New 8' }).check();
	await sheet.getByRole('button', { name: 'Played before' }).click();
	await expect(toast(page, '2 games: played before')).toBeVisible();
	await expect(sheet.getByRole('listitem').filter({ hasText: 'New 8' })).toContainText('Played before');
	await expect(sheet.getByRole('checkbox', { name: 'New 8' })).not.toBeChecked();
	const { games } = await restOk(key, 'GET', '/games');
	const marks = Object.fromEntries(games.map((game: any) => [game.title, game.playedBefore]));
	expect(marks).toMatchObject({ 'New 1': false, 'New 2': false, 'New 3': true, 'New 4': null, 'New 8': true });
});

test('the selection is kept between list and sheet and always shows its number', async ({ page }) => {
	const key = await account(page);
	const home = await newLocation(key, 'Home');
	for (let i = 1; i <= 7; i++) await newGame(key, home, { title: `New ${i}` });
	await page.goto('/stats');
	const open = list(page, 'No play logged yet');
	const sheet = page.getByRole('dialog', { name: 'No play logged yet' });
	await expect(open.getByText(/selected/)).toHaveCount(0);
	await open.getByRole('checkbox', { name: 'New 1' }).check();
	await expect(open.getByText('1 game selected')).toBeVisible();
	await open.getByRole('link', { name: 'Show all 7 games' }).click();
	await expect(sheet.getByRole('checkbox', { name: 'New 1' })).toBeChecked();
	await sheet.getByRole('checkbox', { name: 'New 6' }).check();
	await sheet.getByRole('checkbox', { name: 'New 7' }).check();
	await page.keyboard.press('Escape');
	await expect(page.getByRole('dialog')).toHaveCount(0);
	// What only the sheet shows survives ticking boxes in the short list.
	await open.getByRole('checkbox', { name: 'New 2' }).check();
	await open.getByRole('checkbox', { name: 'New 1' }).uncheck();
	await expect(open.getByText('3 games selected')).toBeVisible();
	await open.getByRole('link', { name: 'Show all 7 games' }).click();
	for (const n of [1, 2, 3, 4, 5, 6, 7]) {
		await expect(sheet.getByRole('checkbox', { name: `New ${n}` })).toBeChecked({ checked: [2, 6, 7].includes(n) });
	}
	await sheet.getByRole('button', { name: 'Clear selection' }).click();
	await expect(sheet.getByRole('checkbox', { checked: true })).toHaveCount(0);
	await expect(sheet.getByText(/selected/)).toHaveCount(0);
	await sheet.getByRole('checkbox', { name: 'New 6' }).check();
	await page.keyboard.press('Escape');
	await open.getByRole('button', { name: 'Played before' }).click();
	await expect(toast(page, '1 game: played before')).toBeVisible();
	const { games } = await restOk(key, 'GET', '/games');
	expect(games.filter((game: any) => game.playedBefore !== null).map((game: any) => game.title)).toEqual(['New 6']);
});

test('the announcement of the selection is there before anything is selected, and takes no space then', async ({ page }) => {
	// Screen readers only report what changes in a region that was already there: a region that only appears
	// along with its text often stays silent.
	const key = await account(page);
	const home = await newLocation(key, 'Home');
	for (let i = 1; i <= 3; i++) await newGame(key, home, { title: `New ${i}` });
	await page.goto('/stats');
	const open = list(page, 'No play logged yet');
	const announcement = open.locator('[aria-live="polite"]');
	await expect(announcement).toHaveCount(1);
	await expect(announcement).toBeEmpty();
	const gap = async () => {
		const above = (await open.getByRole('list').boundingBox())!;
		const below = (await open.getByRole('button', { name: 'Played before' }).boundingBox())!;
		return below.y - (above.y + above.height);
	};
	const rowGap = await open.locator('form').evaluate((form) => parseFloat(getComputedStyle(form).rowGap));
	// The empty region does not push the buttons away: the same gap as between any two parts.
	expect(await gap()).toBeLessThanOrEqual(rowGap + 1);

	await open.getByRole('checkbox', { name: 'New 1' }).check();
	await expect(announcement).toHaveCount(1);
	await expect(announcement).toHaveText('1 game selected');
	await open.getByRole('checkbox', { name: 'New 2' }).check();
	await expect(announcement).toHaveText('2 games selected');
	await open.getByRole('button', { name: 'Clear selection' }).click();
	await expect(announcement).toHaveCount(1);
	await expect(announcement).toBeEmpty();
	expect(await gap()).toBeLessThanOrEqual(rowGap + 1);
});

test('even more than 200 games can be marked at once', async ({ page }) => {
	const key = await account(page);
	const rows = (from: number, to: number) =>
		Array.from({ length: to - from }, (_, i) => ({ title: `Game ${from + i}`, location: 'Home' }));
	await newLocation(key, 'Home');
	await restOk(key, 'POST', '/games/import', { dryRun: false, rows: rows(0, 150) });
	await restOk(key, 'POST', '/games/import', { dryRun: false, rows: rows(150, 230) });
	await page.goto('/stats?list=open');
	const sheet = page.getByRole('dialog');
	await sheet.getByRole('button', { name: 'Select all' }).click();
	await expect(sheet.getByText('230 games selected')).toBeVisible();
	await sheet.getByRole('button', { name: 'Never played' }).click();
	await expect(toast(page, '230 games: never played')).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(page.getByRole('link', { name: 'Show all 230 games' })).toHaveAttribute('href', '/stats?list=never');
});

test('without plays the stats invite you to log one', async ({ page }) => {
	const key = await account(page);
	await page.goto('/stats');
	await expect(page.getByRole('link', { name: 'Go to your games' })).toBeVisible();
	await newGame(key, await newLocation(key), { title: 'Azul' });
	await page.reload();
	await expect(page.getByRole('main').getByRole('link', { name: 'Log a play' })).toHaveAttribute('href', '/diary/new');
	await expect(list(page, 'Most played')).toHaveCount(0);
	await expect(list(page, 'No play logged yet')).toContainText('Azul');
});

test('games of others cannot be marked', async ({ page }) => {
	const foreign = keyFor('stats-foreign');
	const game = await newGame(foreign, await newLocation(foreign), { title: 'Secret' });
	await account(page);
	const response = await page.request.post('/stats?/mark', {
		headers: { origin: app },
		form: { game: String(game.id), played: 'no' },
		maxRedirects: 0
	});
	expect(response.status()).toBe(400);
	expect(withDb((db) => db.prepare('SELECT played_before AS p FROM games WHERE id = ?').get(game.id))).toEqual({ p: null });
	await page.goto('/stats');
	await expect(page.getByText('Secret')).toHaveCount(0);
});
