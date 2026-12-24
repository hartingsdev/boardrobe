import { createHash } from 'node:crypto';
import { expect, test, type Page } from '../support/test';
import { createKey } from '../../src/lib/server/auth/keys';
import { accountFor } from '../../src/lib/server/auth/session';
import { app, keyFor, newGame, newLocation, provider, restOk, signInAs, unique, withDb } from '../support/api';
import { onOneDay, today } from '../support/days';

// Every test has its own account; only the tests for signing in need the users of the test service.
async function account(page: Page) {
	const user = unique('diary').replace(' ', '-');
	await signInAs(page.context(), user);
	return keyFor(user);
}

const phone = { width: 390, height: 800 };
const sheet = (page: Page, name = 'Log a play') => page.getByRole('dialog', { name });
const save = (page: Page) => sheet(page).getByRole('button', { name: 'Log a play' });
const toast = (page: Page, text: string) => page.getByRole('status').filter({ hasText: text });
const person = (page: Page, name: string) => page.getByRole('dialog').getByRole('button', { name, exact: true });
/** The field for who played, and the people in it. */
const who = (page: Page) => page.getByRole('dialog').getByRole('combobox', { name: 'Who played?' });
const seated = (page: Page, name: string) => page.getByRole('dialog').getByRole('button', { name: `Remove ${name}`, exact: true });
const offers = (page: Page) => page.getByRole('dialog').getByRole('listbox').getByRole('option');
const offer = (page: Page, name: string) => page.getByRole('dialog').getByRole('option', { name, exact: true });
/** Types a name and takes the first suggestion. */
async function enter(page: Page, name: string) {
	await who(page).fill(name);
	await who(page).press('Enter');
}
const plays = async (key: string) => (await restOk(key, 'GET', '/plays')).plays;

test('three taps from the games view: today, location of the game, back to the details', async ({ page }) => {
	await page.setViewportSize(phone);
	const key = await account(page);
	await newLocation(key, 'Home');
	const away = await newLocation(key, 'Cabin');
	const game = await newGame(key, away, { title: 'Azul', maxMinutes: 45 });
	const before = today();
	await page.goto('/games?minutes=60');
	await page.getByRole('link', { name: /Azul/ }).click();
	await sheet(page, 'Azul').getByRole('link', { name: 'Log a play' }).click();
	await expect(sheet(page).getByLabel('Game', { exact: true })).toHaveValue(String(game.id));
	// The button can be reached without scrolling, otherwise it would be more than three taps.
	await page.setViewportSize({ width: 320, height: 568 });
	await expect(save(page)).toBeInViewport({ ratio: 1 });
	await save(page).click();
	await expect(toast(page, 'Play logged')).toBeVisible();
	await expect(page).toHaveURL(`/games/${game.id}?minutes=60`);
	await expect(sheet(page, 'Azul')).toContainText('1 play, rank 1 of 1');
	const logged = await plays(key);
	// Two different days only if midnight fell into the test.
	expect([before, today()]).toContain(logged[0].playedOn);
	expect(logged).toMatchObject([
		{ game: { id: game.id }, locationName: 'Cabin', players: [], note: null }
	]);
});

test('two quick clicks make one play', async ({ page }) => {
	const key = await account(page);
	const game = await newGame(key, await newLocation(key), { title: 'Azul' });
	await page.goto(`/diary/new?game=${game.id}`);
	await save(page).dblclick();
	await expect(toast(page, 'Play logged')).toBeVisible();
	expect(await plays(key)).toHaveLength(1);
});

test('without a game the form says what is missing; the location follows the game until you choose one yourself', async ({ page }) => {
	const key = await account(page);
	const home = await newLocation(key, 'Home');
	const away = await newLocation(key, 'Cabin');
	await newGame(key, home, { title: 'Azul' });
	await newGame(key, away, { title: 'Catan' });
	await page.goto('/diary');
	await page.getByRole('link', { name: 'Log a play' }).first().click();
	await save(page).click();
	const game = sheet(page).getByLabel('Game', { exact: true });
	await expect(game).toHaveAccessibleDescription('Choose a game.');
	await expect(game).toBeFocused();
	const place = sheet(page).getByLabel('Location');
	await game.selectOption('Catan');
	await expect(place).toHaveValue(String(away));
	await game.selectOption('Azul');
	await expect(place).toHaveValue(String(home));
	await place.selectOption('No location');
	await game.selectOption('Catan');
	await expect(place).toHaveValue('');
	await save(page).click();
	await expect(page).toHaveURL('/diary');
	expect(await plays(key)).toMatchObject([{ game: { title: 'Catan' }, locationName: null }]);
});

test('players: the most recent ones first; whoever is added is a guest of this play only', async ({ page }) => {
	const key = await account(page);
	const game = await newGame(key, await newLocation(key), { title: 'Azul' });
	for (const name of ['Anna', 'Ben']) await restOk(key, 'POST', '/players', { name }, 201);
	await restOk(key, 'POST', '/plays', { gameId: game.id, playedOn: '2026-11-01', newPlayers: ['Cem'] }, 201);
	await page.goto(`/diary/new?game=${game.id}`);
	await who(page).click();
	await expect(offers(page)).toHaveText(['Cem', 'Anna', 'Ben']);
	// The list stays open for the next one; a tap beside it closes it.
	await offer(page, 'Ben').click();
	await offer(page, 'Cem').click();
	await expect(offers(page)).toHaveText(['Anna']);
	await sheet(page).getByRole('heading', { name: 'Log a play' }).click();
	await expect(offers(page)).toHaveCount(0);
	await seated(page, 'Ben').click();
	await seated(page, 'Cem').click();

	await who(page).fill('Eva');
	await expect(offers(page)).toHaveText(['Add “Eva” as a guest', 'Add “Eva” to People']);
	await who(page).press('Enter');
	await expect(seated(page, 'Eva, guest')).toBeVisible();
	await expect(who(page)).toHaveValue('');
	// Enter adds instead of sending the form; a known name means that player.
	await enter(page, 'anna');
	await expect(seated(page, 'Anna')).toBeVisible();
	await expect(sheet(page)).toBeVisible();
	// A name still in the field counts too.
	await who(page).fill('Finn');
	await save(page).click();
	await expect(toast(page, 'Play logged')).toBeVisible();
	expect((await plays(key))[0]).toMatchObject({ players: [{ name: 'Anna' }], guests: [{ name: 'Eva' }, { name: 'Finn' }] });
	const list = (await restOk(key, 'GET', '/players')).players.map(({ name }: { name: string }) => name);
	expect(list).toEqual(['Anna', 'Ben', 'Cem']);
});

test('how it was today: one tap, reasons only for “didn’t fit”, changed and removed later', async ({ page }) => {
	await page.setViewportSize(phone);
	const key = await account(page);
	const game = await newGame(key, await newLocation(key), { title: 'Azul' });
	const answer = (name: string) => page.getByRole('group', { name: 'How was it today?' }).getByRole('button', { name, exact: true });
	const reasons = page.getByRole('group', { name: 'What was it?' });
	const saved = async () => (await plays(key)).map(({ outcome, outcomeReasons }: Record<string, unknown>) => [outcome, outcomeReasons]);

	await page.goto(`/diary/new?game=${game.id}`);
	for (const name of ['Anna', 'Ben']) await enter(page, name);
	await answer('Great').click();
	await expect(reasons).toBeHidden();
	await answer('Didn’t fit').click();
	await expect(answer('Great')).toHaveAttribute('aria-pressed', 'false');
	for (const name of ['Too long', 'Too few players']) await reasons.getByRole('button', { name }).click();
	await save(page).click();
	await expect(toast(page, 'Play logged')).toBeVisible();
	expect(await saved()).toEqual([['didnt_fit', ['too_few_players', 'too_long']]]);
	await page.getByRole('dialog').getByRole('heading', { name: 'Plays' }).click();
	await expect(page.getByRole('list', { name: 'Latest plays' })).toContainText('2 players: didn’t fit, too few players, too long');

	await page.goto('/diary');
	const entry = page.getByRole('main').getByRole('link', { name: /Azul/ });
	await expect(entry).toContainText('Didn’t fit, too few players, too long');
	await entry.click();
	await expect(reasons.getByRole('button', { name: 'Too long' })).toHaveAttribute('aria-pressed', 'true');
	// Another answer drops the reasons, also when going back to the first one.
	await answer('Okay').click();
	await expect(reasons).toBeHidden();
	await answer('Didn’t fit').click();
	await expect(reasons.locator('[aria-pressed=true]')).toHaveCount(0);
	await answer('Okay').click();
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(entry).toContainText('Okay');
	expect(await saved()).toEqual([['okay', []]]);

	// Pressing the answer once more removes it.
	await entry.click();
	await answer('Okay').click();
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(entry).not.toContainText('Okay');
	expect(await saved()).toEqual([[null, []]]);
});

const question = (page: Page, name: string) => page.getByRole('dialog').getByRole('group', { name });
const results = async (key: string) => (await plays(key)).map(({ winners, won }: Record<string, unknown>) => [winners, won]);

test('who won: the people of the play with one tap each, changed and removed later', async ({ page }) => {
	await page.setViewportSize(phone);
	const key = await account(page);
	const game = await newGame(key, await newLocation(key), { title: 'Azul' });
	await restOk(key, 'POST', '/players', { name: 'Anna' }, 201);
	const winner = (name: string) => question(page, 'Who won?').getByRole('button', { name, exact: true });

	await page.goto(`/diary/new?game=${game.id}`);
	// Without people there is nothing to ask.
	await expect(question(page, 'How was it today?')).toBeVisible();
	await expect(question(page, 'Who won?')).toHaveCount(0);
	for (const name of ['Anna', 'Ben', 'Jonas']) await enter(page, name);
	await expect(question(page, 'Who won?').getByRole('button')).toHaveText(['Anna', 'Ben', 'Jonas']);
	await winner('Anna').click();
	// Also with the keyboard.
	await winner('Jonas').press('Space');
	await winner('Ben').click();
	await expect(winner('Ben')).toHaveAttribute('aria-pressed', 'true');
	// Whoever is taken out has not won either, also after coming back.
	await seated(page, 'Ben, guest').click();
	await expect(winner('Ben')).toHaveCount(0);
	await enter(page, 'Ben');
	await expect(winner('Ben')).toHaveAttribute('aria-pressed', 'false');
	await save(page).click();
	await expect(toast(page, 'Play logged')).toBeVisible();
	expect(await results(key)).toEqual([[['Anna', 'Jonas'], null]]);
	await page.getByRole('dialog').getByRole('heading', { name: 'Plays' }).click();
	await expect(page.getByRole('list', { name: 'Latest plays' })).toContainText('Anna and Jonas won');

	await page.goto('/diary');
	const entry = page.getByRole('main').getByRole('link', { name: /Azul/ });
	await expect(entry).toContainText('Anna and Jonas won');
	await entry.click();
	await expect(winner('Jonas')).toHaveAttribute('aria-pressed', 'true');
	await winner('Jonas').click();
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(entry).toContainText('Anna won');
	await entry.click();
	await winner('Anna').click();
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(entry).not.toContainText('won');
	expect(await results(key)).toEqual([[[], null]]);
});

test('a cooperative game asks “Did you win?”; no answer is not the same as lost', async ({ page }) => {
	const key = await account(page);
	const home = await newLocation(key);
	const coop = await newGame(key, home, { title: 'Pandemic', mode: 'cooperative' });
	await newGame(key, home, { title: 'Azul' });
	const answer = (name: string) => question(page, 'Did you win?').getByRole('button', { name, exact: true });
	const entry = page.getByRole('main').getByRole('link', { name: /Pandemic/ });

	await page.goto(`/diary/new?game=${coop.id}`);
	await enter(page, 'Eva');
	await expect(question(page, 'Who won?')).toHaveCount(0);
	// The question follows the game.
	await sheet(page).getByLabel('Game', { exact: true }).selectOption('Azul');
	await expect(question(page, 'Who won?')).toBeVisible();
	await expect(question(page, 'Did you win?')).toHaveCount(0);
	await sheet(page).getByLabel('Game', { exact: true }).selectOption('Pandemic');
	await save(page).click();
	await expect(toast(page, 'Play logged')).toBeVisible();
	expect(await results(key)).toEqual([[[], null]]);

	await page.goto('/diary');
	await expect(entry).not.toContainText('together');
	for (const [name, text, won] of [['Yes', 'Won together', true], ['No', 'Lost together', false]] as const) {
		await entry.click();
		await answer(name).click();
		await page.getByRole('button', { name: 'Save' }).click();
		await expect(entry).toContainText(text);
		expect(await results(key)).toEqual([[[], won]]);
	}
	await entry.click();
	await expect(answer('No')).toHaveAttribute('aria-pressed', 'true');
	await answer('No').click();
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(entry).not.toContainText('together');
	expect(await results(key)).toEqual([[[], null]]);
});

test('saving a play again keeps its winner, even if the game has become cooperative since', async ({ page }) => {
	const key = await account(page);
	const game = await newGame(key, await newLocation(key), { title: 'Azul' });
	const play = await restOk(key, 'POST', '/plays', { gameId: game.id, guests: ['Eva', 'Finn'], winners: ['Eva'] }, 201);
	await restOk(key, 'PATCH', `/games/${game.id}`, { mode: 'cooperative' });
	await page.goto(`/diary/${play.id}`);
	await expect(question(page, 'Who won?')).toBeVisible();
	await page.getByRole('dialog').getByLabel('Note').fill('Late');
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(page.getByRole('main').getByRole('link', { name: /Azul/ })).toContainText('Late');
	expect(await results(key)).toEqual([[['Eva'], null]]);
});

/** Signs in through the test service. The service's cookies stay, so it recognises the person again. */
async function signInAtProvider(page: Page, user: string) {
	await expect(page).toHaveURL(new RegExp(`^${provider}/interaction/`));
	await page.getByRole('button', { name: user }).click();
	await expect(page).toHaveURL(new RegExp(`^${app}/`));
}
const keyOf = (user: string) => withDb((db) => createKey(db, accountFor(db, provider, user), 'Browser test', false).secret);

/** Ends exactly this session on the server; the cookie stays in the browser. */
async function endSession(page: Page) {
	const token = (await page.context().cookies(app)).find(({ name }) => name === 'brb_session')!.value;
	const hash = createHash('sha256').update(token).digest('hex');
	expect(withDb((db) => db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hash).changes)).toBe(1);
}

test('expired sign-in: after signing in everything is back and is saved once', async ({ page }) => {
	const key = keyOf('anna');
	const game = await newGame(key, await newLocation(key, `Place ${process.pid}-a`), { title: 'Azul' });
	const player = `Cem ${process.pid}`;
	await restOk(key, 'POST', '/players', { name: player }, 201);
	await page.goto(`/diary/new?game=${game.id}`);
	await signInAtProvider(page, 'anna');
	await sheet(page).getByLabel('Date').fill('2026-11-30');
	await enter(page, player);
	await enter(page, 'Eva');
	await sheet(page).getByLabel('Note').fill('Close finish');
	await person(page, 'Didn’t fit').click();
	await person(page, 'Wrong mood').click();
	await question(page, 'Who won?').getByRole('button', { name: 'Eva' }).click();
	const requestId = await page.locator('input[name=requestId]').inputValue();
	expect(requestId.length).toBeGreaterThan(8);
	await endSession(page);
	const addresses: string[] = [];
	page.on('request', (request) => addresses.push(request.url()));
	await save(page).click();

	await expect(page.getByText('Your entries are still here. Save them again.')).toBeVisible();
	await expect(page).toHaveURL(`/diary/new?game=${game.id}`);
	await expect(sheet(page).getByLabel('Date')).toHaveValue('2026-11-30');
	await expect(seated(page, player)).toBeVisible();
	await expect(seated(page, 'Eva, guest')).toBeVisible();
	await expect(sheet(page).getByLabel('Note')).toHaveValue('Close finish');
	await expect(person(page, 'Wrong mood')).toHaveAttribute('aria-pressed', 'true');
	await expect(question(page, 'Who won?').getByRole('button', { name: 'Eva' })).toHaveAttribute('aria-pressed', 'true');
	await expect(page.locator('input[name=requestId]')).toHaveValue(requestId);
	expect(addresses.join()).not.toContain('Close');
	await save(page).click();
	await expect(toast(page, 'Play logged')).toBeVisible();
	expect((await restOk(key, 'GET', `/plays?gameId=${game.id}`)).plays).toMatchObject([
		{ playedOn: '2026-11-30', note: 'Close finish' }
	]);
	// After that the draft is gone.
	await page.goto(`/diary/new?game=${game.id}`);
	await expect(sheet(page).getByLabel('Note')).toHaveValue('');
});

test('a draft never appears in a different account', async ({ page }) => {
	await page.goto('/games');
	await signInAtProvider(page, 'anna');
	const key = keyOf('anna');
	await newLocation(key, `Place ${process.pid}-b`);
	await newLocation(keyOf('ben'), `Place ${process.pid}-b`);
	await page.goto('/games/new');
	await page.getByLabel('Title').fill('Secret gift');
	await endSession(page);
	// The service should ask for the person.
	await page.context().clearCookies();
	await page.getByRole('button', { name: 'Add game' }).click();
	await signInAtProvider(page, 'ben');
	await expect(page).toHaveURL('/games/new');
	await expect(page.getByLabel('Title')).toHaveValue('');
	await expect.poll(() => page.evaluate(() => JSON.stringify(sessionStorage))).not.toContain('gift');
});

test('the form for games survives an expired sign-in as well', async ({ page }) => {
	const key = keyOf('anna');
	await newLocation(key, `Place ${process.pid}-c`);
	await page.goto('/games/new');
	await signInAtProvider(page, 'anna');
	await page.getByLabel('Title').fill('Cascadia');
	await page.getByLabel('Note').fill('Borrowed');
	await endSession(page);
	await page.getByRole('button', { name: 'Add game' }).click();
	await expect(page.getByText('Your entries are still here.')).toBeVisible();
	await expect(page.getByLabel('Title')).toHaveValue('Cascadia');
	await expect(page.getByLabel('Note')).toHaveValue('Borrowed');
	// Cancel discards the draft, but asks first.
	await page.getByRole('link', { name: 'Cancel' }).click();
	await page.getByRole('dialog', { name: 'Discard your entries?' }).getByRole('button', { name: 'Discard' }).click();
	await expect(page).toHaveURL('/games');
	await page.goto('/games/new');
	await expect(page.getByLabel('Title')).toHaveValue('');
});

test('the first location survives an expired sign-in too', async ({ page }) => {
	const user = unique('diary').replace(' ', '-');
	await signInAs(page.context(), user);
	await page.goto('/games');
	await page.getByLabel('Name of the location').fill('Home');
	await endSession(page);
	const login = page.waitForRequest((request) => request.url().startsWith(`${app}/auth/login`));
	await page.getByRole('button', { name: 'Add location' }).click();
	expect((await login).url()).toBe(`${app}/auth/login?next=%2Fgames`);
	// The same account signs in again.
	await expect(page).toHaveURL(new RegExp(`^${provider}/`));
	await signInAs(page.context(), user);
	await page.goto('/games');
	await expect(page.getByLabel('Name of the location')).toHaveValue('Home');
});

/** Loses the next response to a save: the server saves, the browser never learns about it. */
async function loseResponse(page: Page) {
	let lost = false;
	await page.route('**/diary/new**', async (route) => {
		if (route.request().method() !== 'POST' || lost) return route.continue();
		lost = true;
		await route.fetch({ maxRedirects: 0 });
		await route.abort();
	});
}

test('if the response is lost, trying again does not create a second play', async ({ page }) => {
	const key = await account(page);
	const game = await newGame(key, await newLocation(key), { title: 'Azul' });
	await page.goto(`/diary/new?game=${game.id}`);
	await loseResponse(page);
	await save(page).click();
	await expect(sheet(page).getByRole('alert')).toContainText('Your entries are still here');
	// It stays the same play after a reload too.
	await page.reload();
	await expect(page.getByText('Your entries are still here.')).toBeVisible();
	await save(page).click();
	await expect(toast(page, 'Play logged')).toBeVisible();
	expect(await plays(key)).toHaveLength(1);
});

test('a change after a lost response leads to the saved play', async ({ page }) => {
	const key = await account(page);
	const place = 'Cabin';
	const game = await newGame(key, await newLocation(key, place), { title: 'Azul' });
	await page.goto(`/diary/new?game=${game.id}`);
	await loseResponse(page);
	await sheet(page).getByLabel('Note').fill('First version');
	await save(page).click();
	await expect(sheet(page).getByRole('alert')).toBeVisible();
	await sheet(page).getByLabel('Note').fill('Second version');
	await who(page).fill('Eva');
	await save(page).click();
	const edit = sheet(page, 'Edit play');
	await expect(edit.getByText('This play was already saved')).toBeVisible();
	// The new details are already there, after a reload too; saving takes them over.
	await expect(edit.getByLabel('Note')).toHaveValue('Second version');
	await expect(edit.getByLabel('Location').locator('option:checked')).toHaveText(place);
	await expect(toast(page, 'Play logged')).toHaveCount(0);
	expect(await plays(key)).toMatchObject([{ note: 'First version' }]);
	await page.reload();
	await expect(edit.getByLabel('Note')).toHaveValue('Second version');
	await edit.getByRole('button', { name: 'Save' }).click();
	await expect(page).toHaveURL(`/games/${game.id}`);
	expect(await plays(key)).toMatchObject([{ note: 'Second version', locationName: place, guests: [{ name: 'Eva' }] }]);
});

test('closing with entries asks first, without entries it does not', async ({ page }) => {
	const key = await account(page);
	const game = await newGame(key, await newLocation(key), { title: 'Azul' });
	const play = await restOk(key, 'POST', '/plays', { gameId: game.id, playedOn: '2026-12-01' }, 201);
	const question = sheet(page, 'Discard your entries?');
	await page.setViewportSize(phone);
	for (const path of ['/diary/new', `/diary/${play.id}`]) {
		await page.goto(path);
		const form = sheet(page, path.endsWith('new') ? 'Log a play' : 'Edit play');
		await form.getByLabel('Note').fill('Important');
		const ways = [
			() => page.keyboard.press('Escape'),
			() => page.mouse.click(195, 10),
			() => form.getByRole('button', { name: 'Close' }).click()
		];
		for (const way of ways) {
			await way();
			await expect(question).toBeVisible();
			await question.getByRole('button', { name: 'Keep editing' }).click();
			await expect(question).toHaveCount(0);
			await expect(form.getByLabel('Note')).toHaveValue('Important');
		}
		// Escape several times in a row must not close the sheet past the question.
		for (let i = 0; i < 5; i++) await page.keyboard.press('Escape');
		await page.waitForTimeout(200);
		await expect(page).toHaveURL(path);
		expect(await page.locator('dialog:modal').count()).toBeGreaterThan(0);
		// Escape on the question leads back to the form; from there it asks again.
		if (await question.isVisible()) await page.keyboard.press('Escape');
		await expect(question).toHaveCount(0);
		await expect(form.getByLabel('Note')).toHaveValue('Important');
		await page.keyboard.press('Escape');
		await question.getByRole('button', { name: 'Discard' }).click();
		await expect(page).toHaveURL('/diary');
		await expect(page.getByRole('dialog')).toHaveCount(0);
	}
	await page.goto('/diary/new');
	await sheet(page).getByLabel('Note').fill('x');
	await sheet(page).getByLabel('Note').fill('');
	await page.keyboard.press('Escape');
	await expect(page).toHaveURL('/diary');
	await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('entries are grouped by month, can be changed and, after a confirmation, deleted', async ({ page }) => {
	const key = await account(page);
	const home = await newLocation(key, 'Home');
	const azul = await newGame(key, home, { title: 'Azul' });
	const catan = await newGame(key, home, { title: 'Catan' });
	const enter = (gameId: number, playedOn: string, extra = {}) =>
		restOk(key, 'POST', '/plays', { gameId, playedOn, ...extra }, 201);
	await enter(azul.id, '2026-11-29');
	await enter(catan.id, '2026-12-14', { newPlayers: ['Anna', 'Ben'], note: 'Close' });
	await enter(azul.id, '2026-12-06');
	await page.goto('/diary');
	const months = page.getByRole('main').getByRole('heading', { level: 2 });
	await expect(months).toHaveText(['December 2026', 'November 2026']);
	const december = page.getByRole('list', { name: 'December 2026' }).getByRole('listitem');
	await expect(december).toHaveCount(2);
	await expect(december.first()).toContainText(/Catan.*Mon, 14 December, Home.*with Anna, Ben.*Close/s);
	await expect(december.last()).toContainText('Sun, 6 December, Home');

	await december.first().getByRole('link').click();
	const edit = sheet(page, 'Edit play');
	await seated(page, 'Anna').click();
	await edit.getByLabel('Date').fill('2026-11-30');
	await edit.getByRole('button', { name: 'Save' }).click();
	await expect(toast(page, 'Saved.')).toBeVisible();
	await expect(page).toHaveURL('/diary');
	const november = page.getByRole('list', { name: 'November 2026' }).getByRole('listitem');
	await expect(november.first()).toContainText(/Catan.*Mon, 30 November, Home.*with Ben/s);

	await november.first().getByRole('link').click();
	await edit.getByRole('button', { name: 'Delete' }).click();
	await expect(edit.getByText('Delete this play?')).toBeVisible();
	await edit.getByRole('button', { name: 'Cancel' }).last().click();
	await expect(edit.getByRole('button', { name: 'Delete' })).toBeFocused();
	await edit.getByRole('button', { name: 'Delete' }).click();
	await edit.getByRole('button', { name: 'Yes, delete' }).click();
	await expect(toast(page, 'Play deleted.')).toBeVisible();
	await expect(november).toHaveCount(1);
	expect(await plays(key)).toHaveLength(2);
});

test('the calendar shows the poster of the latest play for each day and outlines today', async ({ page }) => {
	const key = await account(page);
	const home = await newLocation(key, 'Home');
	const azul = await newGame(key, home, { title: 'Azul', motif: 'tiles' });
	const gone = await newGame(key, home, { title: 'Catan', motif: 'island' });
	const enter = (gameId: number, playedOn: string) => restOk(key, 'POST', '/plays', { gameId, playedOn }, 201);
	// The same day twice: logged later means newer. February in a leap year.
	await enter(azul.id, '2024-02-29');
	await enter(gone.id, '2024-02-29');
	await enter(azul.id, '2024-02-01');
	await restOk(key, 'POST', `/games/${gone.id}/archive`);
	await onOneDay(async (day) => {
		await enter(azul.id, day);
		await page.goto('/diary');
	});

	const month = page.locator('section', { has: page.getByRole('heading', { name: 'February 2024' }) });
	await expect(month.getByText('3 plays')).toBeVisible();
	const calendar = month.getByTestId('calendar');
	// The list beside it says everything; screen readers do not get the calendar.
	await expect(calendar).toHaveAttribute('aria-hidden', 'true');
	await expect(calendar.locator('a, button')).toHaveCount(0);
	// First the weekdays, then three empty places: 1 February 2024 was a Thursday.
	const texts = (await calendar.locator(':scope > *').allTextContents()).map((text) => text.trim());
	expect(texts.slice(0, 12)).toEqual(['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun', '', '', '', '', '2']);
	expect(texts).toHaveLength(7 + 3 + 29);
	const look = (item: ReturnType<Page['locator']>) => item.locator('svg').evaluate((svg) => svg.outerHTML);
	const entry = (title: string) => month.getByRole('listitem').filter({ hasText: title }).first();
	expect(await look(calendar.locator(':scope > *').last())).toBe(await look(entry('Catan')));
	expect(await look(calendar.locator(':scope > *').nth(10))).toBe(await look(entry('Azul')));

	// Today is outlined, with a poster too, and no other day is.
	const cell = page.getByTestId('calendar').first().getByTestId('today');
	await expect(cell.locator('svg')).toHaveCount(1);
	expect(await cell.evaluate((cell) => getComputedStyle(cell).outlineStyle)).toBe('solid');
	await expect(page.getByTestId('today')).toHaveCount(1);
});

test('the form has the colours of the chosen game at the top and follows the selection', async ({ page }) => {
	const key = await account(page);
	const home = await newLocation(key, 'Home');
	const azul = await newGame(key, home, { title: 'Azul', color: 1 });
	await newGame(key, home, { title: 'Catan', color: 4 });
	const color = (name?: string) =>
		sheet(page, name).locator('header').evaluate((node) => getComputedStyle(node).backgroundColor);
	await page.goto('/diary/new');
	await expect(sheet(page)).toBeVisible();
	const none = await color();
	await page.goto(`/diary/new?game=${azul.id}`);
	await expect(sheet(page)).toBeVisible();
	expect(await color()).toBe('rgb(255, 207, 92)');
	expect(none).not.toBe('rgb(255, 207, 92)');
	await sheet(page).getByLabel('Game', { exact: true }).selectOption('Catan');
	await expect.poll(() => color()).toBe('rgb(29, 49, 112)');
	// Only the header: the form itself stays plain.
	expect(await sheet(page).evaluate((node) => getComputedStyle(node).backgroundColor)).toBe('rgb(255, 255, 255)');
	const play = await restOk(key, 'POST', '/plays', { gameId: azul.id }, 201);
	await page.goto(`/diary/${play.id}`);
	await expect(sheet(page, 'Edit play')).toBeVisible();
	expect(await color('Edit play')).toBe('rgb(255, 207, 92)');
});

test('the name of a deleted location is kept when changing a play', async ({ page }) => {
	const key = await account(page);
	const home = await newLocation(key, 'Home');
	const away = await newLocation(key, 'Cabin');
	const game = await newGame(key, home, { title: 'Azul' });
	const play = await restOk(key, 'POST', '/plays', { gameId: game.id, locationId: away, playedOn: '2026-12-01' }, 201);
	withDb((db) => db.prepare('DELETE FROM locations WHERE id = ?').run(away));
	await page.goto(`/diary/${play.id}`);
	const place = sheet(page, 'Edit play').getByLabel('Location');
	await expect(place.locator('option:checked')).toHaveText('Cabin');
	await page.getByLabel('Note').fill('Rain');
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(toast(page, 'Saved.')).toBeVisible();
	expect(await plays(key)).toMatchObject([{ note: 'Rain', locationId: null, locationName: 'Cabin' }]);
	await page.getByRole('main').getByRole('listitem').getByRole('link').click();
	await place.selectOption('Home');
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(page.getByRole('dialog')).toHaveCount(0);
	expect(await plays(key)).toMatchObject([{ locationId: home, locationName: 'Home' }]);
});

test('shows the latest 100 and older ones on request', async ({ page }) => {
	const key = await account(page);
	const game = await newGame(key, await newLocation(key), { title: 'Azul' });
	withDb((db) => {
		const { account_id: id } = db.prepare('SELECT account_id FROM games WHERE id = ?').get(game.id) as { account_id: number };
		const insert = db.prepare("INSERT INTO plays (account_id, game_id, played_on, note) VALUES (?, ?, date('2026-12-01', ?), ?)");
		db.transaction(() => {
			for (let i = 0; i < 130; i++) insert.run(id, game.id, `-${i} days`, `No.  ${i}`);
		})();
	});
	await page.goto('/diary');
	const entries = page.getByRole('main').getByRole('listitem');
	await expect(entries).toHaveCount(100);
	// The list stops in the middle of August, its calendar and its number do not.
	const august = page.locator('section', { has: page.getByRole('heading', { name: 'August 2026' }) });
	await expect(august.getByRole('listitem')).toHaveCount(8);
	await expect(august.getByText('31 plays, 8 of them in the list')).toBeVisible();
	await expect(august.getByTestId('calendar').locator('svg')).toHaveCount(31);
	await expect(page.getByTestId('calendar')).toHaveCount(5);
	// Before the page is ready, the link loads the longer list as a page of its own, which starts at the top.
	await page.waitForFunction(() => window.earlySubmits === undefined);
	await page.getByRole('link', { name: 'Show older' }).click();
	await expect(entries).toHaveCount(130);
	await expect(page.getByRole('link', { name: 'Show older' })).toHaveCount(0);
	await expect(august.getByText('31 plays', { exact: true })).toBeVisible();
	await expect(entries.nth(100).getByRole('link')).toBeFocused();
	await entries.nth(120).getByRole('link').click();
	await expect(page.getByRole('dialog')).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(page).toHaveURL('/diary?count=200');
	await expect(entries).toHaveCount(130);
});

test('closing leads back to where you came from', async ({ page }) => {
	const key = await account(page);
	const game = await newGame(key, await newLocation(key), { title: 'Azul' });
	await page.goto(`/games/${game.id}`);
	await page.getByRole('link', { name: 'Log a play' }).click();
	await sheet(page).getByRole('button', { name: 'Cancel' }).click();
	await expect(page).toHaveURL(`/games/${game.id}`);
	await page.goto(`/diary/new?game=${game.id}`);
	await expect(sheet(page)).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(page).toHaveURL(`/games/${game.id}`);
	await page.getByRole('dialog', { name: 'Azul' }).getByRole('link', { name: 'Back', exact: true }).click();
	await expect(page.getByRole('dialog')).toHaveCount(0);
	await page.getByRole('link', { name: 'Diary' }).click();
	const opener = page.getByRole('main').getByRole('link', { name: 'Log a play' }).first();
	await opener.click();
	await expect(page.getByRole('dialog')).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(page).toHaveURL('/diary');
	await expect(opener).toBeFocused();
});

test('plays and games of others do not exist', async ({ page }) => {
	const foreign = keyFor('diary-foreign');
	const game = await newGame(foreign, await newLocation(foreign), { title: 'Secret' });
	const play = await restOk(foreign, 'POST', '/plays', { gameId: game.id }, 201);
	const key = await account(page);
	await newGame(key, await newLocation(key), { title: 'Azul' });
	expect((await page.goto(`/diary/${play.id}`))!.status()).toBe(404);
	expect((await page.goto('/diary/abc'))!.status()).toBe(404);
	expect((await page.goto(`/diary/new?game=${game.id}`))!.status()).toBe(404);
	for (const action of ['save', 'delete']) {
		const response = await page.request.post(`/diary/${play.id}?/${action}`, {
			headers: { origin: app },
			form: { note: 'taken over', playedOn: '2026-12-01' },
			maxRedirects: 0
		});
		expect(response.status(), action).toBe(404);
	}
	expect(await plays(foreign)).toMatchObject([{ note: null }]);
});

test('an empty diary explains how to start', async ({ page }) => {
	const key = await account(page);
	await page.goto('/diary/new');
	await expect(page).toHaveURL('/diary');
	await expect(page.getByText('No play logged yet')).toBeVisible();
	await expect(page.getByRole('link', { name: 'Go to your games' })).toBeVisible();
	await newGame(key, await newLocation(key), { title: 'Azul' });
	await page.reload();
	await expect(page.getByRole('main').getByRole('link', { name: 'Log a play' })).toHaveCount(1);
});

test('at 320 px the form fits even with long names', async ({ page }) => {
	const key = await account(page);
	const game = await newGame(key, await newLocation(key, 'Ferienwohnung an der Ostseeküste bei Kühlungsborn'), {
		title: 'Donaudampfschifffahrtsgesellschaftskapitänspatent'
	});
	const name = 'Maximiliane-Theodora-Wilhelmine-von-und-zu-Hohenlohe';
	await restOk(key, 'POST', '/plays', { gameId: game.id, newPlayers: [name] }, 201);
	await page.setViewportSize({ width: 320, height: 640 });
	await page.goto(`/diary/new?game=${game.id}`);
	await who(page).click();
	await offer(page, name).click();
	await expect(seated(page, name)).toBeVisible();
	await who(page).fill('M');
	const overflow = () =>
		page.evaluate(() =>
			[document.documentElement, ...document.querySelectorAll('dialog[open] :not(.visually-hidden)')]
				.filter((node) => node.scrollWidth > node.clientWidth + 1 && getComputedStyle(node).overflowX !== 'visible')
				.map((node) => node.tagName + '.' + node.className)
		);
	expect(await overflow()).toEqual([]);
	await page.goto('/diary');
	expect(await overflow()).toEqual([]);
});

test('a game taken along: any place can be given, and is suggested next time', async ({ page }) => {
	const user = unique('diary-elsewhere').replace(' ', '-');
	await signInAs(page.context(), user);
	const key = keyFor(user);
	const game = await newGame(key, await newLocation(key, 'Home'), { title: 'Azul' });
	await page.goto(`/diary/new?game=${game.id}`);
	const form = page.getByRole('dialog', { name: 'Log a play' });
	await expect(form.getByLabel('Where?')).toHaveCount(0);
	await form.getByLabel('Location').selectOption('Somewhere else …');
	await form.getByRole('button', { name: 'Log a play' }).click();
	await expect(form.getByText('Say where you played')).toBeVisible();
	await expect(form.getByLabel('Where?')).toBeFocused();
	await form.getByLabel('Where?').fill('At Alex’s');
	await form.getByRole('button', { name: 'Log a play' }).click();
	await expect(page).toHaveURL(`/games/${game.id}`);
	const [play] = (await restOk(key, 'GET', '/plays')).plays;
	expect(play).toMatchObject({ locationId: null, locationName: 'At Alex’s' });
	// The game itself stays where it is kept.
	expect((await restOk(key, 'GET', `/games/${game.id}`)).locationId).not.toBeNull();

	await page.goto(`/diary/${play.id}`);
	const edit = page.getByRole('dialog', { name: 'Edit play' });
	await expect(edit.getByLabel('Location').locator('option:checked')).toHaveText('At Alex’s');
	await page.goto('/diary/new');
	await form.getByLabel('Location').selectOption('Somewhere else …');
	await expect(form.locator('datalist option')).toHaveAttribute('value', 'At Alex’s');
});

test('a guest is not suggested again until added to People', async ({ page }) => {
	await page.setViewportSize(phone);
	const key = await account(page);
	const game = await newGame(key, await newLocation(key), { title: 'Azul' });
	await restOk(key, 'POST', '/players', { name: 'Anna' }, 201);
	await page.goto(`/diary/new?game=${game.id}`);
	for (const name of ['Jonas', 'Anna']) await enter(page, name);
	await sheet(page).getByRole('group', { name: 'How was it today?' }).getByRole('button', { name: 'Great' }).click();
	await save(page).click();
	await expect(toast(page, 'Play logged')).toBeVisible();
	// Guests count as players.
	await page.getByRole('dialog').getByRole('heading', { name: 'Plays' }).click();
	const latest = page.getByRole('list', { name: 'Latest plays' });
	await expect(latest).toContainText('with Anna, Jonas');
	await expect(latest).toContainText('2 players: great');

	await page.goto('/diary/new');
	await who(page).click();
	await expect(offers(page)).toHaveText(['Anna']);

	const [play] = await plays(key);
	await page.goto(`/diary/${play.id}`);
	const edit = sheet(page, 'Edit play');
	await seated(page, 'Jonas, guest').click();
	await who(page).fill('Jonas');
	await offer(page, 'Add “Jonas” to People').click();
	await expect(seated(page, 'Jonas, new')).toBeVisible();
	await edit.getByRole('button', { name: 'Save' }).click();
	await expect(toast(page, 'Saved.')).toBeVisible();
	expect((await plays(key))[0]).toMatchObject({ players: [{ name: 'Anna' }, { name: 'Jonas' }], guests: [] });
	expect((await restOk(key, 'GET', '/players')).players).toHaveLength(2);
});

test('a player who is off the list stays in a play when it is changed', async ({ page }) => {
	const key = await account(page);
	const game = await newGame(key, await newLocation(key), { title: 'Azul' });
	const play = await restOk(key, 'POST', '/plays', { gameId: game.id, playedOn: '2026-11-01', newPlayers: ['Anna'] }, 201);
	await page.goto('/more/players');
	await page.getByRole('link', { name: /^Anna/ }).click();
	await page.getByRole('button', { name: 'Take off the list' }).click();
	await expect(toast(page, '“Anna” is no longer on the list.')).toBeVisible();
	await page.goto('/diary/new');
	await who(page).fill('Anna');
	await expect(offer(page, 'Add “Anna” as a guest')).toBeVisible();
	await expect(offer(page, 'Anna')).toHaveCount(0);
	await page.goto(`/diary/${play.id}`);
	const edit = sheet(page, 'Edit play');
	await expect(seated(page, 'Anna')).toBeVisible();
	await edit.getByLabel('Note').fill('Rematch');
	await edit.getByRole('button', { name: 'Save' }).click();
	await expect(toast(page, 'Saved.')).toBeVisible();
	expect((await plays(key)).find(({ id }: { id: number }) => id === play.id)).toMatchObject({ note: 'Rematch', players: [{ name: 'Anna' }] });

	await page.goto('/more/players');
	await page.getByRole('button', { name: 'Put back: Anna' }).click();
	await expect(toast(page, '“Anna” is back on the list.')).toBeVisible();
	await expect(page.getByRole('heading', { name: 'No longer on the list' })).toHaveCount(0);
});

test('a big round is shortened in the diary and on the page of the game; the play itself shows everybody', async ({ page }) => {
	const key = await account(page);
	const game = await newGame(key, await newLocation(key), { title: 'Werewolf' });
	const names = Array.from({ length: 100 }, (_, index) => `Villager ${index + 1}x`);
	const play = await restOk(key, 'POST', '/plays', { gameId: game.id, guests: names, winners: names.slice(0, 20) }, 201);
	const company = `with ${names.slice(0, 8).join(', ')} and 92 more`;
	const winners = `${names.slice(0, 8).join(', ')} and 12 more won`;
	for (const path of ['/diary', `/games/${game.id}`]) {
		const response = await page.goto(path);
		// Not only hidden: the page does not carry them.
		expect(await response!.text(), path).not.toContain('Villager 30x');
		const list = path === '/diary' ? page.getByRole('main') : page.getByRole('dialog');
		await expect(list.getByText(company), path).toBeAttached();
		await expect(list.getByText(winners), path).toBeAttached();
	}
	await page.goto(`/diary/${play.id}`);
	await expect(seated(page, 'Villager 100x, guest')).toBeAttached();
});
