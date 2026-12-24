import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { expect, test, type Page } from '../support/test';
import { app, keyFor, newGame, newLocation, provider, rest, restOk, signInAs, unique, withDb } from '../support/api';
import { daysAgo, today } from '../support/days';

async function account(page: Page) {
	const user = unique('more').replace(' ', '-');
	await signInAs(page.context(), user);
	return keyFor(user);
}

const toast = (page: Page, text: string) => page.getByRole('status').filter({ hasText: text });
const entry = (page: Page, name: string) => page.getByRole('main').getByRole('listitem').filter({ hasText: name });

test('“About and licences” names the licence, links to the source and lists the packages', async ({ page }) => {
	await account(page);
	await page.goto('/more');
	await page.getByRole('link', { name: /About and licences/ }).click();
	await expect(page).toHaveURL('/more/about');
	const main = page.getByRole('main');
	await expect(main).toContainText('GNU Affero General Public License');
	await expect(main.getByRole('link', { name: 'Source code and licence text' })).toHaveAttribute('href', /^https:\/\/github\.com\//);
	const list = main.locator('details');
	await expect(list.getByRole('listitem')).toHaveCount(0);
	await list.getByText(/\d+ packages/).click();
	await expect(list.getByRole('listitem').filter({ hasText: 'better-sqlite3' })).toHaveCount(1);
	await expect(list.getByRole('listitem').filter({ hasText: 'svelte' }).first()).toBeVisible();
});

test('“My stuff” names all areas in a fixed order, each has its page', async ({ page }) => {
	const key = await account(page);
	const game = await newGame(key, await newLocation(key, 'Home'), { title: 'Azul' });
	await page.goto('/more');
	const names = ['Where your games are', 'Categories', 'Tags', 'Archive', 'Share your shelf', 'People', 'Connect agent', 'Save a copy', 'What’s new', 'About and licences', 'Sign out'];
	const entries = page.getByRole('main').locator('li');
	await expect(entries.locator('b')).toHaveText(names);
	await expect(page.getByRole('main').getByRole('heading', { level: 2 })).toHaveText(['Your shelf', 'Who you play with', 'Your account']);
	await expect(entries.nth(0)).toContainText('Home: 1 game');
	await expect(entries.nth(1)).toContainText('and 5 more');
	await expect(entries.nth(2)).toContainText('None yet');
	await expect(entries.nth(3)).toContainText('Games that left your shelf');
	await expect(entries.nth(4)).toContainText('Show what you have with a link');
	await expect(entries.nth(5)).toContainText('Nobody added yet');
	await expect(page.getByText('Boardrobe development', { exact: true })).toBeVisible();
	for (const name of names.slice(0, -1)) {
		await page.getByRole('main').getByRole('link', { name: new RegExp(`^${name}`) }).click();
		await expect(page.getByRole('heading', { level: 1 })).toHaveText(name);
		await page.goBack();
	}
	// The lines below say what there is.
	await restOk(key, 'POST', '/plays', { gameId: game.id, newPlayers: ['Ben', 'Anna'] }, 201);
	await restOk(key, 'POST', `/games/${game.id}/archive`);
	await page.reload();
	await expect(entries.nth(5)).toContainText('Anna, Ben');
	for (const name of ['Cem', 'Dana', 'Eva']) await restOk(key, 'POST', '/players', { name }, 201);
	await page.reload();
	await expect(entries.nth(5)).toContainText('Anna, Ben, Cem and 2 more');
	await expect(entries.nth(3)).toContainText('1 game no longer on your shelf');
});

test('after an update a dot leads to “What’s new” and goes once the page has been opened, on every device', async ({ page, browser }) => {
	const user = unique('news').replace(' ', '-');
	await signInAs(page.context(), user);
	const dots = (on: Page) => on.getByRole('img', { name: 'New', exact: true });
	const main = page.getByRole('main');
	const link = main.getByRole('link', { name: /What’s new/ });
	// A new account has nothing to catch up on.
	await page.goto('/more');
	await expect(link).toBeVisible();
	await expect(dots(page)).toHaveCount(0);

	withDb((db) => db.prepare('UPDATE accounts SET news_seen = NULL WHERE sub = ?').run(`${user}-${process.pid}`));
	for (const width of [390, 1280]) {
		await page.setViewportSize({ width, height: 800 });
		await page.goto('/games');
		await expect(dots(page)).toBeVisible();
	}
	await page.getByRole('navigation').getByRole('link', { name: 'My stuff New' }).click();
	await expect(dots(page)).toHaveCount(2);
	// Pointing at the link loads other pages in advance; that is not reading.
	await link.hover();
	await page.waitForTimeout(300);
	await page.reload();
	await expect(dots(page)).toHaveCount(2);

	await link.click();
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('What’s new');
	await expect(main.getByRole('heading', { level: 2 }).first()).toHaveText(/^Version \d+\.\d+\.\d+$/);
	await expect(dots(page)).toHaveCount(0);
	await main.getByRole('link', { name: 'Back: My stuff' }).click();
	await expect(link).toBeVisible();
	await expect(dots(page)).toHaveCount(0);

	const other = await browser.newContext();
	await signInAs(other, user);
	const elsewhere = await other.newPage();
	await elsewhere.goto('/more');
	await expect(elsewhere.getByRole('link', { name: /What’s new/ })).toBeVisible();
	await expect(dots(elsewhere)).toHaveCount(0);
	await other.close();
});

test('a tab from before an update shows the new notes, and only opening the page marks them as seen', async ({ page }) => {
	const user = unique('stale').replace(' ', '-');
	await signInAs(page.context(), user);
	const sub = `${user}-${process.pid}`;
	const seen = () => withDb((db) => db.prepare('SELECT news_seen FROM accounts WHERE sub = ?').pluck().get(sub));
	await page.goto('/more');
	// The update comes while the tab is open: it has no dot and does not know the new notes.
	withDb((db) => db.prepare('UPDATE accounts SET news_seen = NULL WHERE sub = ?').run(sub));
	const link = page.getByRole('main').getByRole('link', { name: /What’s new/ });
	await expect(link.getByRole('img', { name: 'New' })).toHaveCount(0);
	await link.hover();
	await page.waitForTimeout(300);
	expect(seen()).toBeNull();

	// The click loads the page as a whole, in its new version.
	await page.evaluate(() => Object.assign(window, { old: true }));
	await link.click();
	await expect(page.getByRole('heading', { level: 1 })).toHaveText('What’s new');
	expect(await page.evaluate(() => 'old' in window)).toBe(false);
	expect(seen()).not.toBeNull();

	// Going back to it does not: it shows what the server has by then.
	await page.getByRole('main').getByRole('link', { name: 'Back: My stuff' }).click();
	await expect(link).toBeVisible();
	await page.route('**/more/whats-new/__data.json*', async (route) => {
		const response = await route.fetch();
		await route.fulfill({ response, body: (await response.text()).replaceAll('Boardrobe now speaks German.', 'Something newer.') });
	});
	await page.goBack();
	await expect(page.getByRole('main')).toContainText('Something newer.');
});

test('signing out ends the session and deletes drafts', async ({ page }) => {
	await account(page);
	await page.goto('/more');
	await page.evaluate(() => sessionStorage.setItem('draft:play', JSON.stringify({ account: 1, url: '/x', values: 'Note' })));
	await page.getByRole('button', { name: 'Sign out' }).click();
	await expect(page).toHaveURL(new RegExp(`^${provider}/interaction/`));
	// The same tab on the same origin sees the same storage.
	await page.goto('/healthz');
	expect(await page.evaluate(() => JSON.stringify({ ...sessionStorage }))).not.toContain('Note');
	expect((await page.context().cookies(app)).some(({ name }) => name === 'brb_session')).toBe(false);
});

test('locations: add, rename, main location, delete with a reason', async ({ page }) => {
	const key = await account(page);
	const home = await newLocation(key, 'Home');
	await newGame(key, home, { title: 'Azul' });
	await page.goto('/more/locations');
	await expect(entry(page, 'Home')).toContainText('Main location, 1 game');
	await page.getByRole('button', { name: 'Add location' }).click();
	const name = page.getByLabel('New location');
	await expect(name).toHaveAccessibleDescription('Enter a name.');
	await name.fill('home');
	await page.getByRole('button', { name: 'Add location' }).click();
	await expect(name).toHaveAccessibleDescription('There is already a location called “home”.');
	await name.fill('Basement');
	await name.press('Enter');
	await expect(toast(page, '“Basement” has been added.')).toBeVisible();
	await expect(name).toHaveValue('');
	await expect(entry(page, 'Basement')).toContainText('0 games');

	await entry(page, 'Basement').getByRole('link').click();
	const sheet = page.getByRole('dialog', { name: 'Basement' });
	await sheet.getByLabel('Name').fill('Cabin');
	await sheet.getByRole('button', { name: 'Save' }).click();
	await expect(toast(page, 'Saved.')).toBeVisible();
	await expect(page.getByRole('dialog')).toHaveCount(0);
	await entry(page, 'Cabin').getByRole('link').click();
	await page.getByRole('dialog').getByRole('button', { name: 'Make main location' }).click();
	await expect(entry(page, 'Cabin')).toContainText('Main location');
	await expect(entry(page, 'Home')).not.toContainText('Main location');

	const remove = async (place: string) => {
		await entry(page, place).getByRole('link').click();
		await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
		await page.getByRole('dialog').getByRole('button', { name: 'Yes, delete' }).click();
	};
	await remove('Home');
	await expect(page.getByRole('alert')).toHaveText('There are still games at this location. Move them first.');
	// Once for the question, once for the sheet.
	await page.keyboard.press('Escape');
	await page.keyboard.press('Escape');
	await expect(page).toHaveURL('/more/locations');
	await remove('Cabin');
	await expect(toast(page, '“Cabin” has been deleted.')).toBeVisible();
	await expect(entry(page, 'Home')).toContainText('Main location');
});

test('players: add, rename, delete only without plays', async ({ page }) => {
	const key = await account(page);
	const game = await newGame(key, await newLocation(key), { title: 'Azul' });
	await restOk(key, 'POST', '/plays', { gameId: game.id, newPlayers: ['Anna'] }, 201);
	await page.goto('/more/players');
	await page.getByLabel('New player').fill('Ben');
	await page.getByRole('button', { name: 'Add player' }).click();
	await expect(toast(page, '“Ben” has been added.')).toBeVisible();
	await entry(page, 'Ben').getByRole('link').click();
	await page.getByRole('dialog').getByLabel('Name').fill('Benno');
	await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
	await expect(entry(page, 'Benno')).toBeVisible();
	for (const [name, text] of [['Benno', null], ['Anna', 'This player appears in logged plays.']] as const) {
		await entry(page, name).getByRole('link').click();
		await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click();
		await page.getByRole('dialog').getByRole('button', { name: 'Yes, delete' }).click();
		if (text) await expect(page.getByRole('alert')).toContainText(text);
		else await expect(entry(page, name)).toHaveCount(0);
	}
	expect((await restOk(key, 'GET', '/players')).players.map((player: any) => player.name)).toEqual(['Anna']);
});

test('a new name survives an expired sign-in', async ({ page }) => {
	await page.goto('/more/players');
	await page.getByRole('button', { name: 'anna' }).click();
	await page.getByLabel('New player').fill('Zoë');
	const token = (await page.context().cookies(app)).find(({ name }) => name === 'brb_session')!.value;
	const hash = createHash('sha256').update(token).digest('hex');
	withDb((db) => db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hash));
	await page.getByRole('button', { name: 'Add player' }).click();
	await expect(page.getByText('Your entries are still here.')).toBeVisible();
	await expect(page).toHaveURL('/more/players');
	await expect(page.getByLabel('New player')).toHaveValue('Zoë');
});

test('archive: restoring asks only without a location, deleting only without plays', async ({ page }) => {
	const key = await account(page);
	const home = await newLocation(key, 'Home');
	const gone = await newLocation(key, 'Basement');
	const played = await newGame(key, home, { title: 'Azul' });
	const homeless = await newGame(key, gone, { title: 'Catan' });
	const unwanted = await newGame(key, home, { title: 'Risk' });
	await restOk(key, 'POST', '/plays', { gameId: played.id }, 201);
	for (const { id } of [played, homeless, unwanted]) await restOk(key, 'POST', `/games/${id}/archive`);
	withDb((db) => {
		db.prepare('UPDATE games SET location_id = NULL WHERE id = ?').run(homeless.id);
		db.prepare('DELETE FROM locations WHERE id = ?').run(gone);
	});
	await page.goto('/more/archive');
	await expect(entry(page, 'Azul')).toContainText('1 play');
	await expect(entry(page, 'Azul').getByRole('button', { name: /Delete/ })).toHaveCount(0);
	await expect(entry(page, 'Azul').getByRole('combobox')).toHaveCount(0);
	await entry(page, 'Azul').getByRole('button', { name: /Restore/ }).click();
	await expect(toast(page, '“Azul” is back on the shelf: Home')).toBeVisible();
	await expect(entry(page, 'Azul')).toHaveCount(0);

	await entry(page, 'Catan').getByRole('button', { name: /Restore/ }).click();
	const place = entry(page, 'Catan').getByRole('combobox');
	await expect(place).toHaveAccessibleDescription('Choose a location for the game to go back to.');
	await place.selectOption('Home');
	await entry(page, 'Catan').getByRole('button', { name: /Restore/ }).click();
	await expect(entry(page, 'Catan')).toHaveCount(0);

	await entry(page, 'Risk').getByRole('button', { name: /Delete/ }).click();
	await entry(page, 'Risk').getByRole('button', { name: 'Yes, delete' }).click();
	await expect(toast(page, '“Risk” has been deleted.')).toBeVisible();
	await expect(page.getByText('The archive is empty')).toBeVisible();
	const { games } = await restOk(key, 'GET', '/games');
	expect(games.map((game: any) => [game.title, game.locationId])).toEqual([['Azul', home], ['Catan', home]]);
});

test('a key appears exactly once and ends when it is revoked', async ({ page, context }) => {
	await account(page);
	await context.grantPermissions(['clipboard-read', 'clipboard-write']);
	const addresses: string[] = [];
	page.on('request', (request) => addresses.push(request.url()));
	await page.goto('/more/access');
	await page.getByRole('radio', { name: 'Other' }).check();
	await expect(page.getByText(`${app}/mcp`, { exact: true })).toBeVisible();
	await page.getByRole('button', { name: 'Copy address' }).click();
	expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(`${app}/mcp`);
	await expect(page.getByText('Set this header.')).toBeVisible();
	await expect(page.getByLabel('What is the key for?')).toBeVisible();

	await page.getByRole('button', { name: 'Create key' }).click();
	await expect(page.getByLabel('What is the key for?')).toHaveAccessibleDescription(/Enter a name\./);
	await page.getByLabel('What is the key for?').fill('My script');
	await page.getByRole('checkbox', { name: 'Read only' }).check();
	await page.getByRole('button', { name: 'Create key' }).click();
	const shown = page.getByText(/^brb_[\w-]{43}$/);
	await expect(shown).toBeVisible();
	const secret = (await shown.textContent())!;
	await page.getByRole('button', { name: 'Copy key' }).click();
	expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(secret);
	await expect(entry(page, 'My script')).toContainText(/Read only.*Never used/s);
	expect((await rest(secret, 'GET', '/games')).status).toBe(200);
	expect((await rest(secret, 'POST', '/players', { name: 'Anna' })).status).toBe(403);

	const stored = await page.evaluate(() => JSON.stringify([{ ...sessionStorage }, { ...localStorage }, history.state]));
	expect(stored).not.toContain(secret);
	expect(addresses.join()).not.toContain(secret);
	expect(await readFile('.e2e-data/server.log', 'utf8')).not.toContain(secret);
	await page.reload();
	await expect(entry(page, 'My script')).toContainText('Last used on');
	expect(await page.content()).not.toContain(secret);

	await entry(page, 'My script').getByRole('button', { name: /Revoke/ }).click();
	expect((await rest(secret, 'GET', '/games')).status).toBe(200);
	await entry(page, 'My script').getByRole('button', { name: 'Yes, revoke' }).click();
	await expect(toast(page, '“My script” has been revoked.')).toBeVisible();
	await expect(entry(page, 'My script')).toHaveCount(0);
	expect((await rest(secret, 'GET', '/games')).status).toBe(401);
});

test('without the request in the background no key is created', async ({ page, browser }) => {
	await account(page);
	const cookies = await page.context().cookies();
	const count = () => withDb((db) => (db.prepare("SELECT COUNT(*) AS n FROM api_keys WHERE name = 'Lost'").get() as { n: number }).n);
	const response = await page.request.post('/more/access?/create', {
		headers: { origin: app, accept: 'text/html' },
		form: { name: 'Lost' }
	});
	expect(response.status()).toBe(400);
	expect(await response.text()).not.toMatch(/brb_/);
	expect(count()).toBe(0);

	// Before the JavaScript is ready the form cannot be sent, not even with Enter.
	const context = await browser.newContext({ javaScriptEnabled: false });
	await context.addCookies(cookies);
	const bare = await context.newPage();
	const loaded = await bare.goto(`${app}/more/access`);
	expect(loaded!.headers()['cache-control']).toBe('private, no-store');
	await expect(bare.getByRole('button', { name: 'Create key' })).toBeDisabled();
	await bare.getByLabel('What is the key for?').fill('Lost');
	await bare.getByLabel('What is the key for?').press('Enter');
	await bare.reload();
	expect(count()).toBe(0);
	await context.close();
});

test('a key gets an end and can be rotated, which ends the old one at once', async ({ page }) => {
	await account(page);
	await page.goto('/more/access');
	const life = page.getByLabel('How long should it work?');
	await expect(life).toHaveValue('90');
	await page.getByLabel('What is the key for?').fill('My agent');
	await life.selectOption('Until a day you pick');
	await page.getByRole('button', { name: 'Create key' }).click();
	await expect(page.getByText(/^brb_/)).toHaveCount(0);
	const day = daysAgo(-3);
	await page.getByLabel('Last day').fill(day);
	const shown = page.getByText(/^brb_[\w-]{43}$/);
	const read = async () => {
		await expect(shown).toBeVisible();
		const secret = (await shown.textContent())!;
		await page.getByRole('button', { name: 'Done' }).click();
		return secret;
	};
	const status = async (secret: string) => (await rest(secret, 'GET', '/games')).status;
	await page.getByRole('button', { name: 'Create key' }).click();
	// While a key is shown, no other one can push it away.
	await expect(shown).toBeVisible();
	await expect(page.getByRole('button', { name: /^Rotate/ })).toHaveCount(0);
	const first = await read();
	const item = entry(page, 'My agent');
	await expect(item).toContainText(/Expires in [23] days/);

	const rotate = item.getByRole('button', { name: 'Rotate: My agent' });
	await rotate.click();
	await expect(item.getByLabel('How long should it work?')).toBeFocused();
	// Each question stands alone: the other button would be beside its answers.
	const revoke = item.getByRole('button', { name: 'Revoke: My agent' });
	await expect(revoke).toHaveCount(0);
	await item.getByRole('button', { name: 'Cancel' }).click();
	await expect(rotate).toBeFocused();
	await revoke.click();
	await expect(rotate).toHaveCount(0);
	await item.getByRole('button', { name: 'Cancel' }).click();
	await expect(revoke).toBeFocused();
	await rotate.click();
	await item.getByLabel('How long should it work?').selectOption('1 year');
	await item.getByRole('button', { name: 'Yes, rotate' }).click();
	await expect(page.getByRole('heading', { name: 'Your new key “My agent”' })).toBeVisible();
	const second = await read();
	expect(second).not.toBe(first);
	expect([await status(first), await status(second)]).toEqual([401, 200]);
	await expect(item).toContainText(/rotated on .*Works until /s);

	await rotate.click();
	// The length from last time is suggested again.
	await expect(item.getByLabel('How long should it work?')).toHaveValue('365');
	await item.getByRole('button', { name: 'Yes, rotate' }).click();
	const third = await read();
	expect([await status(first), await status(second), await status(third)]).toEqual([401, 401, 200]);
	await page.reload();
	for (const secret of [first, second, third]) expect(await page.content()).not.toContain(secret);
});

test('an expired key says so and works again after rotating', async ({ page }) => {
	await account(page);
	await page.goto('/more/access');
	await page.getByLabel('What is the key for?').fill('Over');
	await page.getByRole('button', { name: 'Create key' }).click();
	const secret = (await page.getByText(/^brb_[\w-]{43}$/).textContent())!;
	const hash = createHash('sha256').update(secret).digest('hex');
	withDb((db) => db.prepare("UPDATE api_keys SET expires_on = '2026-01-01' WHERE key_hash = ?").run(hash));
	expect((await rest(secret, 'GET', '/games')).status).toBe(401);
	await page.reload();
	const item = entry(page, 'Over');
	await expect(item).toContainText('Expired after 1 Jan 2026');
	await item.getByRole('button', { name: /^Rotate/ }).click();
	await item.getByLabel('How long should it work?').selectOption('No end');
	await item.getByRole('button', { name: 'Yes, rotate' }).click();
	const fresh = (await page.getByText(/^brb_[\w-]{43}$/).textContent())!;
	expect((await rest(fresh, 'GET', '/games')).status).toBe(200);
	await expect(item).toContainText('Works without an end');
});

test('after “Done” things continue at the name', async ({ page }) => {
	await account(page);
	await page.goto('/more/access');
	const name = page.getByLabel('What is the key for?');
	await name.fill('Script');
	await page.getByRole('button', { name: 'Create key' }).click();
	await page.getByRole('button', { name: 'Done' }).click();
	await expect(name).toBeFocused();
	await expect(page.getByText(/^brb_/)).toHaveCount(0);
});

test('a change of account in another tab is noticed on the next change of page', async ({ page }) => {
	const first = keyFor('switch-a');
	await newGame(first, await newLocation(first), { title: `Game of A ${process.pid}` });
	const second = keyFor('switch-b');
	await newGame(second, await newLocation(second), { title: `Game of B ${process.pid}` });
	const idOf = (title: string) =>
		withDb((db) => db.prepare('SELECT MAX(account_id) AS id FROM games WHERE title = ?').get(title) as { id: number }).id;
	await signInAs(page.context(), 'switch-a');
	await page.goto('/games');
	await expect(page.getByRole('link', { name: /Game of A/ })).toBeVisible();
	await signInAs(page.context(), 'switch-b');
	await page.getByRole('link', { name: 'My stuff' }).click();
	await page.getByRole('link', { name: 'People' }).click();
	await page.getByLabel('New player').fill('Zoë');
	await page.context().clearCookies({ name: 'brb_session' });
	await page.route('**/auth/login**', (route) => route.fulfill({ status: 204 }));
	await page.getByRole('button', { name: 'Add player' }).click();
	const stored = () => page.evaluate(() => Object.values({ ...sessionStorage }).find((text) => text.includes('Zoë')) ?? 'null');
	await expect.poll(async () => JSON.parse(await stored())?.account).toBe(idOf(`Game of B ${process.pid}`));
});

test('the sheet for renaming asks only if the name has been changed', async ({ page }) => {
	const key = await account(page);
	await newLocation(key, 'Home');
	await newLocation(key, 'Basement');
	await page.goto('/more/locations');
	const sheet = page.getByRole('dialog', { name: 'Basement' });
	const question = page.getByRole('dialog', { name: 'Discard your entries?' });

	// Without a change it closes immediately, even if you typed into it and put everything back.
	await entry(page, 'Basement').getByRole('link').click();
	await expect(sheet).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(page.getByRole('dialog')).toHaveCount(0);
	await entry(page, 'Basement').getByRole('link').click();
	await expect(sheet).toBeVisible();
	await sheet.getByLabel('Name').fill('Basementx');
	await sheet.getByLabel('Name').fill('Basement');
	await sheet.getByRole('button', { name: 'Close' }).click();
	await expect(page.getByRole('dialog')).toHaveCount(0);

	// With a changed entry it asks; “Keep editing” leaves everything as it is.
	await entry(page, 'Basement').getByRole('link').click();
	await expect(sheet).toBeVisible();
	await sheet.getByLabel('Name').fill('Cabin');
	await page.keyboard.press('Escape');
	await expect(question).toBeVisible();
	await question.getByRole('button', { name: 'Keep editing' }).click();
	await expect(question).toHaveCount(0);
	await expect(sheet.getByLabel('Name')).toHaveValue('Cabin');

	// “Discard” closes without saving.
	await sheet.getByRole('button', { name: 'Close' }).click();
	await question.getByRole('button', { name: 'Discard' }).click();
	await expect(page.getByRole('dialog')).toHaveCount(0);
	await expect(page).toHaveURL('/more/locations');
	await expect(entry(page, 'Basement')).toHaveCount(1);
	await expect(entry(page, 'Cabin')).toHaveCount(0);

	// After saving it closes without asking, as it does after deleting with a changed name.
	await entry(page, 'Basement').getByRole('link').click();
	await expect(sheet).toBeVisible();
	await sheet.getByLabel('Name').fill('Cabin');
	await sheet.getByRole('button', { name: 'Save' }).click();
	await expect(toast(page, 'Saved.')).toBeVisible();
	await expect(page.getByRole('dialog')).toHaveCount(0);
	await entry(page, 'Cabin').getByRole('link').click();
	const renamed = page.getByRole('dialog', { name: 'Cabin' });
	await expect(renamed).toBeVisible();
	await renamed.getByLabel('Name').fill('To be deleted');
	await renamed.getByRole('button', { name: 'Delete' }).click();
	await renamed.getByRole('button', { name: 'Yes, delete' }).click();
	await expect(toast(page, '“Cabin” has been deleted.')).toBeVisible();
	await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('“Make main location” with a changed name asks before discarding it, just as closing does', async ({ page }) => {
	const key = await account(page);
	await newLocation(key, 'Home');
	await newLocation(key, 'Basement');
	await page.goto('/more/locations');
	const sheet = page.getByRole('dialog', { name: 'Basement' });
	const question = page.getByRole('dialog', { name: 'Discard your entries?' });
	const locations = async () => (await restOk(key, 'GET', '/locations')).locations as { name: string; isMain: boolean }[];

	await entry(page, 'Basement').getByRole('link').click();
	await expect(sheet).toBeVisible();
	await sheet.getByLabel('Name').fill('Cabin');
	await sheet.getByRole('button', { name: 'Make main location' }).click();
	// The name would be lost along with the sheet: it asks instead of silently discarding it.
	await expect(question).toBeVisible();
	await expect(toast(page, '“Basement” is now the main location.')).toBeVisible();
	expect(await locations()).toEqual([{ id: expect.any(Number), name: 'Home', isMain: false, gameCount: 0 }, { id: expect.any(Number), name: 'Basement', isMain: true, gameCount: 0 }]);
	await question.getByRole('button', { name: 'Keep editing' }).click();
	await expect(sheet.getByLabel('Name')).toHaveValue('Cabin');
	// It is not saved; “Discard” closes the sheet, and the name stays the old one.
	await sheet.getByRole('button', { name: 'Close', exact: true }).click();
	await question.getByRole('button', { name: 'Discard' }).click();
	await expect(page.getByRole('dialog')).toHaveCount(0);
	await expect(entry(page, 'Basement')).toContainText('Main location');
	await expect(entry(page, 'Cabin')).toHaveCount(0);

	// Without a change to the name it closes immediately as before.
	await entry(page, 'Home').getByRole('link').click();
	const home = page.getByRole('dialog', { name: 'Home' });
	await expect(home).toBeVisible();
	await home.getByRole('button', { name: 'Make main location' }).click();
	await expect(toast(page, '“Home” is now the main location.')).toBeVisible();
	await expect(page.getByRole('dialog')).toHaveCount(0);
	expect((await locations()).find(({ isMain }) => isMain)?.name).toBe('Home');
});

test('the export downloads your own data as a file', async ({ page }) => {
	const foreign = keyFor('more-foreign');
	await newGame(foreign, await newLocation(foreign, 'Secret place'), { title: 'Secret game' });
	const key = await account(page);
	const game = await newGame(key, await newLocation(key, 'Home'), { title: 'Azul' });
	await restOk(key, 'POST', '/plays', { gameId: game.id, newPlayers: ['Anna'] }, 201);
	await page.goto('/more/export');
	const before = today();
	const [download] = await Promise.all([
		page.waitForEvent('download'),
		page.getByRole('link', { name: 'Download file' }).click()
	]);
	// Two different days only if midnight fell into the test.
	expect([before, today()].map((day) => `boardrobe-${day}.json`)).toContain(download.suggestedFilename());
	const text = await readFile(await download.path(), 'utf8');
	expect(JSON.parse(text)).toMatchObject({
		version: 3,
		locations: [{ name: 'Home' }],
		players: [{ name: 'Anna' }],
		games: [{ title: 'Azul' }],
		plays: [{ game: { title: 'Azul' } }]
	});
	expect(text).not.toMatch(/Secret|brb_|Browser test/);
	const response = await page.request.get('/more/export/file');
	expect(response.headers()['cache-control']).toBe('private, no-store');
	await page.context().clearCookies();
	const anonymous = await page.request.get('/more/export/file', { maxRedirects: 0 });
	expect(anonymous.status()).toBe(303);
});

test('what belongs to others cannot be changed under “My stuff”', async ({ page }) => {
	const foreign = keyFor('more-foreign-2');
	const place = await newLocation(foreign, 'Secret place');
	const player = (await restOk(foreign, 'POST', '/players', { name: 'Secret person' }, 201)).id;
	const game = await newGame(foreign, place, { title: 'Secret game' });
	await restOk(foreign, 'POST', `/games/${game.id}/archive`);
	const foreignKey = withDb((db) => db.prepare('SELECT MAX(id) AS id FROM api_keys WHERE account_id = (SELECT account_id FROM locations WHERE id = ?)').get(place) as { id: number }).id;
	const key = await account(page);
	await newLocation(key, 'Home');
	const send = async (path: string, form: Record<string, string>) =>
		(await page.request.post(path, { headers: { origin: app }, form, maxRedirects: 0 })).status();
	for (const action of ['rename', 'main', 'delete']) {
		expect(await send(`/more/locations?/${action}`, { id: String(place), name: 'X' }), action).toBe(404);
	}
	for (const action of ['rename', 'delete']) {
		expect(await send(`/more/players?/${action}`, { id: String(player), name: 'X' }), action).toBe(404);
	}
	for (const action of ['restore', 'delete']) {
		expect(await send(`/more/archive?/${action}`, { id: String(game.id) }), action).toBe(404);
	}
	expect(await send('/more/access?/revoke', { id: String(foreignKey) })).toBe(404);
	expect((await restOk(foreign, 'GET', '/locations')).locations).toMatchObject([{ name: 'Secret place' }]);
	expect((await restOk(foreign, 'GET', `/games/${game.id}`)).archivedAt).not.toBeNull();
});

test('at 320 px everything fits, and every tap target is 44 px high', async ({ page }) => {
	const key = await account(page);
	const place = await newLocation(key, 'Ferienwohnung-an-der-Ostseeküste-bei-Kühlungsborn');
	const game = await newGame(key, place, { title: 'Donaudampfschifffahrtsgesellschaftskapitänspatent' });
	await newGame(key, place, { title: 'Donaudampfschifffahrtsgesellschaftskapitänsmütze' });
	await restOk(key, 'POST', '/plays', { gameId: game.id, newPlayers: ['Maximiliane-Theodora-Wilhelmine-von-Hohenlohe'] }, 201);
	await page.setViewportSize({ width: 320, height: 640 });
	for (const path of ['/stats', '/more', '/more/locations', '/more/players', '/more/archive', '/more/access', '/more/export']) {
		if (path === '/more/archive') await restOk(key, 'POST', `/games/${game.id}/archive`);
		await page.goto(path);
		const problems = await page.evaluate(() => {
			const found: string[] = [];
			const root = document.documentElement;
			if (root.scrollWidth > root.clientWidth) found.push(`Overflow ${root.scrollWidth}`);
			for (const node of document.querySelectorAll<HTMLElement>('main a, main button, main label:has(input)')) {
				if (node.getBoundingClientRect().height < 43.9) found.push(node.outerHTML.slice(0, 80));
			}
			return found;
		});
		expect(problems, path).toEqual([]);
	}
});

test('categories: added, renamed, merged and deleted, without losing a game', async ({ page }) => {
	const key = await account(page);
	const home = await newLocation(key, 'Home');
	const one = await newGame(key, home, { title: 'One', categories: ['Koop', 'Family'] });
	const two = await newGame(key, home, { title: 'Two', categories: ['Co-op', 'Koop'] });
	const of = async (id: number) => (await restOk(key, 'GET', `/games/${id}`)).categories;
	const link = (name: string) => page.getByRole('link', { name: new RegExp(`^${name}\\b`) });

	await page.goto('/more');
	await page.getByRole('link', { name: 'Categories' }).click();
	await expect(link('Koop')).toContainText('2 games');
	await page.getByLabel('New category').fill('family');
	await page.getByRole('button', { name: 'Add category' }).click();
	await expect(page.getByText('There is already a category called “family”.')).toBeVisible();
	await page.getByLabel('New category').fill('Puzzle');
	await page.getByRole('button', { name: 'Add category' }).click();
	await expect(link('Puzzle')).toContainText('0 games');

	await link('Koop').click();
	const sheet = page.getByRole('dialog');
	await sheet.getByLabel('Name').fill('CO-OP');
	await sheet.getByRole('button', { name: 'Save' }).click();
	await expect(sheet.getByText(/You can merge the two/)).toBeVisible();
	await sheet.getByLabel('Name').fill('Koop');
	await expect(sheet.getByRole('button', { name: 'Merge' })).toBeDisabled();
	await sheet.getByLabel('Merge into').selectOption('Co-op');
	await sheet.getByRole('button', { name: 'Merge' }).click();
	await sheet.getByRole('button', { name: 'Yes, merge' }).click();
	await expect(toast(page, '“Koop” has been merged into “Co-op”.')).toBeVisible();
	await expect(link('Koop')).toHaveCount(0);
	await expect(link('Co-op')).toContainText('2 games');
	expect([await of(one.id), await of(two.id)]).toEqual([['Co-op', 'Family'], ['Co-op']]);

	await link('Family').click();
	await sheet.getByLabel('Name').fill('With children');
	await sheet.getByRole('button', { name: 'Save' }).click();
	await expect(toast(page, 'Saved.')).toBeVisible();
	expect(await of(one.id)).toEqual(['Co-op', 'With children']);

	await link('With children').click();
	await sheet.getByRole('button', { name: 'Delete' }).click();
	await expect(sheet.getByText('1 game will lose this category. No game is deleted.')).toBeVisible();
	await sheet.getByRole('button', { name: 'Yes, delete' }).click();
	await expect(toast(page, '“With children” has been deleted.')).toBeVisible();
	expect(await of(one.id)).toEqual(['Co-op']);
});

test('each agent has its own instructions, and they lead to the form for a key', async ({ page }) => {
	await account(page);
	await page.goto('/more/access');
	const main = page.getByRole('main');
	const command = `claude mcp add --transport http boardrobe ${app}/mcp`;
	// Claude signs in. Nobody is asked for a secret that only the operator has.
	await expect(page.getByRole('radio', { name: 'Claude', exact: true })).toBeChecked();
	await expect(main.getByText(`${app}/mcp`, { exact: true })).toBeVisible();
	await expect(main.getByText('boardrobe-agent', { exact: true })).toBeVisible();
	await expect(main).toContainText('Leave the secret empty');
	// Only the steps of one agent at a time.
	await expect(main).not.toContainText(command);
	await page.getByRole('radio', { name: 'Claude Code' }).check();
	await expect(main).toContainText(command);
	await expect(main).not.toContainText('boardrobe-agent');
	await page.getByRole('radio', { name: 'Codex' }).check();
	await expect(main).toContainText('export BOARDROBE_KEY="YOUR_KEY"');
	await expect(main).toContainText(`codex mcp add boardrobe --url ${app}/mcp --bearer-token-env-var BOARDROBE_KEY`);
	await page.getByRole('radio', { name: 'Other' }).check();
	await expect(main).toContainText('Authorization: Bearer YOUR_KEY');
	await page.getByRole('button', { name: 'Create a key' }).click();
	await expect(page.getByLabel('What is the key for?')).toBeFocused();
	for (const agent of ['Claude', 'Claude Code', 'Codex', 'Other']) {
		await page.getByRole('radio', { name: agent, exact: true }).check();
		await expect(main).not.toContainText(/client secret|and secret/i);
	}
});

test('as long as a new key is shown, the texts to copy contain it', async ({ page }) => {
	await account(page);
	await page.goto('/more/access');
	const guide = page.getByRole('main').locator('ol');
	await page.getByLabel('What is the key for?').fill('Copied');
	await page.getByRole('button', { name: 'Create key' }).click();
	const secret = (await page.getByText(/^brb_[\w-]{43}$/).textContent())!;
	for (const [agent, text] of [
		['Claude Code', `--header "Authorization: Bearer ${secret}"`],
		['Codex', `export BOARDROBE_KEY="${secret}"`],
		['Other', `Authorization: Bearer ${secret}`]
	]) {
		await page.getByRole('radio', { name: agent }).check();
		await expect(guide).toContainText(text);
	}
	await page.getByRole('button', { name: 'Done' }).click();
	await expect(guide).toContainText('Authorization: Bearer YOUR_KEY');
	expect(await page.content()).not.toContain(secret);
});

test('the keys stand to the left of the instructions, on a phone below them', async ({ page }) => {
	await account(page);
	for (const width of [390, 720, 1280]) {
		await page.setViewportSize({ width, height: 800 });
		await page.goto('/more/access');
		const keys = (await page.getByRole('region', { name: 'Your keys' }).boundingBox())!;
		const guide = (await page.getByRole('group', { name: 'Which agent do you use?' }).boundingBox())!;
		if (width < 720) expect(keys.y).toBeGreaterThan(guide.y + guide.height);
		else {
			expect(keys.x + keys.width).toBeLessThan(guide.x);
			expect(Math.abs(keys.y - guide.y)).toBeLessThan(8);
		}
	}
});
