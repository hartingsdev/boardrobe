import { expect, test, type Page } from '../support/test';
import { freshUser, keyFor, newGame, newLocation, restOk, signInAs } from '../support/api';
import { todayInBerlin } from '../../src/lib/shared/dates';
import { addDays } from '../../src/lib/shared/key-life';

// The rules are covered by tests/unit/suggest.test.ts; here it is about the sheet. Where the order matters, the
// recommendation for the number of players fixes it, so that no test depends on chance.

async function account(page: Page) {
	const user = freshUser('suggest');
	await signInAs(page.context(), user);
	return keyFor(user);
}

const sheet = (page: Page) => page.getByRole('dialog', { name: 'What shall we play?' });
const open = (page: Page) => page.getByRole('button', { name: 'What shall we play?' }).click();
const choose = (page: Page, group: string, option: string) =>
	sheet(page).getByRole('group', { name: group }).getByText(option, { exact: true }).click();
const suggested = (page: Page) => sheet(page).getByRole('heading', { level: 3 });
const another = (page: Page) => sheet(page).getByRole('button', { name: 'Another one' });
const play = (page: Page) => sheet(page).getByRole('link', { name: 'Let’s play this' });

/** The calendar day this many days ago, counted from today in Berlin like in the app. */
const daysAgo = (days: number) => addDays(todayInBerlin(new Date()), -days);

const four = { minPlayers: 2, maxPlayers: 4, maxMinutes: 45 };

test('two answers lead to exactly one game with its poster and the reason, and on to the form for the play', async ({ page }) => {
	const key = await account(page);
	const home = await newLocation(key, 'Home');
	const azul = await newGame(key, home, { title: 'Azul', ...four });
	await newGame(key, home, { title: 'Long', ...four, maxMinutes: 150 });
	await newGame(key, home, { title: 'For two', minPlayers: 2, maxPlayers: 2, maxMinutes: 30 });
	await restOk(key, 'POST', '/plays', { gameId: azul.id, playedOn: daysAgo(20) }, 201);
	await page.setViewportSize({ width: 390, height: 800 });
	await page.goto('/games');
	// SvelteKit fetches its own parts a little later; they are not what this is about.
	await page.waitForLoadState('networkidle');
	const requests: string[] = [];
	page.on('request', (request) => requests.push(request.url()));

	// Three taps.
	await open(page);
	await choose(page, 'How many players?', '4');
	await choose(page, 'How much time do you have?', '1 hr');

	await expect(suggested(page)).toHaveText('Azul');
	await expect(sheet(page)).toContainText('Fits four players, up to 45 min. Not played for two weeks.');
	await expect(sheet(page).locator('.poster')).toHaveCount(1);
	// With a single location there is nothing to choose.
	await expect(sheet(page).getByLabel('Where are you?')).toHaveCount(0);
	// What is asked here does not filter the collection, and the suggestion comes from the browser alone.
	await expect(page).toHaveURL('/games');
	expect(requests).toEqual([]);

	await play(page).click();
	await expect(page).toHaveURL(`/diary/new?game=${azul.id}`);
	const form = page.getByRole('dialog', { name: 'Log a play' });
	await expect(form.locator('select').first()).toHaveValue(String(azul.id));
});

test('the choices of the games view are taken over, but not its search', async ({ page }) => {
	const key = await account(page);
	const home = await newLocation(key, 'Home');
	await newGame(key, home, { title: 'Azul', ...four });
	await newGame(key, home, { title: 'Catan', ...four, maxPlayers: 3 });
	await page.goto('/games?q=catan&players=4&minutes=60');
	await open(page);
	await expect(sheet(page).getByRole('radio', { name: '4' })).toBeChecked();
	await expect(sheet(page).getByRole('radio', { name: '1 hr' })).toBeChecked();
	await expect(suggested(page)).toHaveText('Azul');
});

test('“Another one” never repeats a game until the sheet is closed', async ({ page }) => {
	const key = await account(page);
	const home = await newLocation(key, 'Home');
	await newGame(key, home, { title: 'Poor', ...four, poorPlayers: [4] });
	await newGame(key, home, { title: 'Neutral', ...four });
	await newGame(key, home, { title: 'Best', ...four, bestPlayers: [4] });
	await page.goto('/games?players=4');
	await open(page);
	await expect(suggested(page)).toHaveText('Best');
	await expect(sheet(page)).toContainText('Best with four');
	await another(page).click();
	await expect(suggested(page)).toHaveText('Neutral');
	// Not even after another answer, and the same game stays if it still fits.
	await choose(page, 'How much time do you have?', '1 hr');
	await expect(suggested(page)).toHaveText('Neutral');
	await another(page).click();
	await expect(suggested(page)).toHaveText('Poor');
	await expect(sheet(page)).toContainText('Not great with four');
	await another(page).click();
	await expect(suggested(page)).toHaveText('That was every game that fits');
	await expect(play(page)).toHaveCount(0);
	await sheet(page).getByRole('button', { name: 'Start again' }).click();
	await expect(suggested(page)).toHaveText('Best');

	await another(page).click();
	await expect(suggested(page)).toHaveText('Neutral');
	await sheet(page).getByRole('button', { name: 'Close' }).click();
	await open(page);
	await expect(suggested(page)).toHaveText('Best');
});

test('starts at the main location and can be asked about any other one or all', async ({ page }) => {
	const key = await account(page);
	const home = await newLocation(key, 'Home');
	const flat = await newLocation(key, 'Holiday flat');
	const office = await newLocation(key, 'Office');
	await newLocation(key, 'Cellar');
	await newGame(key, office, { title: 'At work', ...four, bestPlayers: [4] });
	await newGame(key, flat, { title: 'Far away', ...four });
	const both = await newGame(key, flat, { title: 'At both', ...four, poorPlayers: [4] });
	await restOk(key, 'PATCH', `/games/${both.id}`, { locationIds: [flat, home] });
	await page.goto('/games?players=4');
	await open(page);
	const where = sheet(page).getByLabel('Where are you?');
	await expect(where.locator('option:checked')).toHaveText('Home');
	await expect(suggested(page)).toHaveText('At both');
	await where.selectOption('Holiday flat');
	await expect(suggested(page)).toHaveText('Far away');
	await where.selectOption('Cellar');
	await expect(suggested(page)).toHaveText('No game fits');
	await expect(sheet(page)).toContainText('None of your games is at “Cellar”.');
	await where.selectOption('Any location');
	await expect(suggested(page)).toHaveText('At work');
});

test('if nothing fits, the sheet names the reason; missing details come last and are pointed out', async ({ page }) => {
	const key = await account(page);
	const home = await newLocation(key, 'Home');
	await newGame(key, home, { title: 'Azul', ...four });
	await page.goto('/games?players=7&minutes=60');
	await open(page);
	await expect(suggested(page)).toHaveText('No game fits');
	await expect(sheet(page)).toContainText('None of your games is for seven players.');
	await expect(another(page)).toHaveCount(0);
	await expect(play(page)).toHaveCount(0);

	await newGame(key, home, { title: 'Mystery' });
	await page.goto('/games?players=4&minutes=60');
	await open(page);
	await expect(suggested(page)).toHaveText('Azul');
	await expect(sheet(page)).not.toContainText('missing');
	await another(page).click();
	await expect(suggested(page)).toHaveText('Mystery');
	await expect(sheet(page)).toContainText('The number of players and the playing time are missing here');
	await another(page).click();
	await expect(suggested(page)).toHaveText('That was every game that fits');
});

test('works with the keyboard alone, and the focus never gets lost', async ({ page }) => {
	const key = await account(page);
	const home = await newLocation(key, 'Home');
	const azul = await newGame(key, home, { title: 'Azul', ...four });
	await page.goto('/games');
	const ask = page.getByRole('button', { name: 'What shall we play?' });
	await ask.focus();
	await page.keyboard.press('Enter');
	await expect(sheet(page).getByRole('button', { name: 'Close' })).toBeFocused();
	await page.keyboard.press('Tab');
	await expect(sheet(page).getByRole('radio', { name: 'Any' }).first()).toBeFocused();
	for (let presses = 0; presses < 4; presses += 1) await page.keyboard.press('ArrowRight');
	await expect(sheet(page).getByRole('radio', { name: '4' })).toBeChecked();
	await page.keyboard.press('Tab');
	await page.keyboard.press('Tab');
	await expect(play(page)).toBeFocused();
	await page.keyboard.press('Tab');
	await expect(another(page)).toBeFocused();
	await page.keyboard.press('Enter');
	await expect(suggested(page)).toHaveText('That was the only game that fits');
	await expect(sheet(page).getByRole('button', { name: 'Start again' })).toBeFocused();
	await page.keyboard.press('Enter');
	await expect(another(page)).toBeFocused();

	await page.keyboard.press('Escape');
	await expect(sheet(page)).toHaveCount(0);
	await expect(ask).toBeFocused();
	await page.keyboard.press('Enter');
	await play(page).focus();
	await page.keyboard.press('Enter');
	await expect(page).toHaveURL(`/diary/new?game=${azul.id}`);
});

test('the poster is put down with a short motion, and without any for whoever wants less', async ({ page }) => {
	const key = await account(page);
	await newGame(key, await newLocation(key, 'Home'), { title: 'Azul', ...four });
	await page.goto('/games');
	const animation = () => sheet(page).locator('.picture').evaluate((element) => getComputedStyle(element).animationName);
	await open(page);
	expect(await animation()).toContain('deal');
	await page.emulateMedia({ reducedMotion: 'reduce' });
	expect(await animation()).toBe('none');
});

test('on a small phone both buttons stay in view, also with a very long title', async ({ page }) => {
	const key = await account(page);
	await newGame(key, await newLocation(key, 'Home'), {
		title: 'Die Siedler von Catan: Städte und Ritter, Erweiterung für fünf bis sechs Spieler (Sonderausgabe)',
		...four
	});
	await newLocation(key, 'Cellar');
	await page.setViewportSize({ width: 320, height: 640 });
	// Otherwise the sheet is still rising between the two measurements.
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await page.goto('/games?players=4');
	await open(page);
	await expect(play(page)).toBeInViewport({ ratio: 1 });
	await expect(another(page)).toBeInViewport({ ratio: 1 });
	const [first, second] = [(await play(page).boundingBox())!, (await another(page).boundingBox())!];
	expect(second.y).toBe(first.y);
	// One line of text each.
	expect(first.height).toBeLessThan(52);
});
