import { expect, test, type Page } from '../support/test';
import { keyFor, linkFor, newGame, newLocation, provider, restOk, signInAs, unique, withDb } from '../support/api';

// A form submitted before the page is ready (slow network, cold start) must neither lose its inputs
// nor lead nowhere. For that the tests hold back the JavaScript, tap and type, and then release it.

async function account(page: Page) {
	const user = unique('early').replace(' ', '-');
	await signInAs(page.context(), user);
	return { key: keyFor(user), user };
}

/**
 * Opens the page, or reloads it without a `path`, without its JavaScript running; `release` releases it and waits until
 * the page is ready.
 */
async function openWithoutScripts(page: Page, path?: string) {
	let open!: () => void;
	const gate = new Promise<void>((resolve) => (open = resolve));
	await page.route('**/_app/**/*.js', async (route) => {
		await gate;
		await route.continue();
	});
	await (path === undefined ? page.reload({ waitUntil: 'commit' }) : page.goto(path, { waitUntil: 'commit' }));
	// Marker: it would be gone after a reload of the page.
	await page.waitForLoadState('domcontentloaded');
	await page.evaluate(() => ((window as unknown as { sameDocument: boolean }).sameDocument = true));
	return {
		release: async () => {
			open();
			// A form that leads straight to another page (signing out) already destroys the context here.
			await expect.poll(() => page.evaluate(() => !(window as any).earlySubmits).catch(() => true)).toBe(true);
		}
	};
}

const sameDocument = (page: Page) =>
	page.evaluate(() => (window as unknown as { sameDocument?: boolean }).sameDocument === true);
const locationCount = (name: string) =>
	withDb((db) => (db.prepare('SELECT COUNT(*) AS n FROM locations WHERE name = ?').get(name) as { n: number }).n);

test('an early tap on “Add location” without a name shows the message as soon as the page is ready', async ({ page }) => {
	await account(page);
	const { release } = await openWithoutScripts(page, '/games');
	const button = page.getByRole('button', { name: 'Add location' });
	await button.click();
	// It is already visible now that the tap has registered.
	await expect(button).toBeDisabled();
	await release();
	await expect(page.getByText('Enter a name.')).toBeVisible();
	await expect(button).toBeEnabled();
	expect(await sameDocument(page)).toBe(true);
});

test('an early tap on “Add location” adds the name entered', async ({ page }) => {
	await account(page);
	const name = unique('Home');
	const { release } = await openWithoutScripts(page, '/games');
	await page.getByLabel('Name of the location').fill(name);
	await page.getByRole('button', { name: 'Add location' }).click();
	expect(locationCount(name)).toBe(0);
	await release();
	await expect(page.getByRole('link', { name: 'Add game' })).toBeVisible();
	expect(locationCount(name)).toBe(1);
	expect(await sameDocument(page)).toBe(true);
});

test('an early Enter in the name field is not lost either', async ({ page }) => {
	await account(page);
	const name = unique('Basement');
	const { release } = await openWithoutScripts(page, '/games');
	await page.getByLabel('Name of the location').fill(name);
	await page.getByLabel('Name of the location').press('Enter');
	await release();
	await expect(page.getByRole('link', { name: 'Add game' })).toBeVisible();
	expect(locationCount(name)).toBe(1);
	expect(await sameDocument(page)).toBe(true);
});

test('an early tap on “Add game” adds the game', async ({ page }) => {
	const { key } = await account(page);
	await newLocation(key, 'Home');
	const { release } = await openWithoutScripts(page, '/games/new');
	await page.getByLabel('Title').fill('Azul');
	await page.getByRole('button', { name: 'Add game' }).click();
	await release();
	await expect(page).toHaveURL(/\/games\/\d+$/);
	await expect(page.getByRole('status').filter({ hasText: '“Azul” is now on the shelf.' })).toBeVisible();
	expect(await sameDocument(page)).toBe(true);
});

test('an early tap on “Sign out” signs out as soon as the page is ready', async ({ page }) => {
	await account(page);
	const { release } = await openWithoutScripts(page, '/more');
	await page.evaluate(() => sessionStorage.setItem('draft:play', JSON.stringify({ account: 1, url: '/x', values: 'Note' })));
	await page.getByRole('button', { name: 'Sign out' }).click();
	await release();
	await expect(page).toHaveURL(new RegExp(`^${provider}/interaction/`));
	await page.goto('/healthz');
	expect(await page.evaluate(() => JSON.stringify({ ...sessionStorage }))).not.toContain('Note');
});

// Whoever chooses something before the page is ready chooses it for the form, not for Svelte: while
// hydrating, Svelte resets a select list to its initial value. The chosen values have to be back
// afterwards, even if nobody has submitted anything yet.
const gameRow = (title: string) =>
	withDb(
		(db) =>
			db.prepare('SELECT id, location_id AS locationId, color, played_before AS playedBefore FROM games WHERE title = ?').get(title) as
				| { id: number; locationId: number; color: number | null; playedBefore: number | null }
				| undefined
	);

test('an option chosen early in the game form stays chosen, even without a tap', async ({ page }) => {
	const { key } = await account(page);
	await newLocation(key, 'AAA');
	const { release } = await openWithoutScripts(page, '/games/new');
	const played = page.getByLabel('Played before the app?');
	await played.selectOption('Yes');
	await release();
	await expect(played).toHaveValue('yes');
	// The initial value can be chosen again afterwards too.
	await played.selectOption('Not sure');
	await expect(played).toHaveValue('');
});

test('a second location, colour and “Played before” chosen early are saved with the early tap', async ({ page }) => {
	const { key } = await account(page);
	const first = await newLocation(key, 'AAA');
	const basement = await newLocation(key, 'Basement');
	const title = unique('Early');
	const { release } = await openWithoutScripts(page, '/games/new');
	await page.getByLabel('Title').fill(title);
	await page.getByRole('button', { name: 'Basement' }).click();
	await page.getByLabel('Played before the app?').selectOption('Yes');
	await page.getByText('Picture and poster').click();
	await page.getByRole('radio', { name: 'Orange' }).check();
	await page.getByRole('button', { name: 'Add game' }).click();
	await release();
	await expect(page).toHaveURL(/\/games\/\d+$/);
	const row = gameRow(title)!;
	expect(row).toMatchObject({ locationId: first, color: 3, playedBefore: 1 });
	expect((await restOk(key, 'GET', `/games/${row.id}`)).locationIds).toEqual([first, basement]);
});

test('a part opened before the page is ready stays open, in the form and on the page of a game', async ({ page }) => {
	const { key } = await account(page);
	const game = await newGame(key, await newLocation(key, 'Home'), { title: 'Azul' });
	const form = await openWithoutScripts(page, `/games/${game.id}/edit`);
	await page.getByText('Picture and poster').click();
	await expect(page.getByLabel('Motif')).toBeVisible();
	await form.release();
	await page.getByRole('radio', { name: 'Orange' }).check();
	await expect(page.getByLabel('Motif')).toBeVisible();

	const detail = await openWithoutScripts(page, `/games/${game.id}`);
	await page.getByRole('heading', { name: 'Location' }).click();
	await detail.release();
	await page.getByRole('button', { name: 'Home' }).click();
	await expect(page.getByText('A game needs at least one location.')).toBeVisible();
});

test('an early press on a number button counts, even with two presses on the same one', async ({ page }) => {
	const { key } = await account(page);
	await newLocation(key, 'Home');
	const title = unique('Numbers');
	const { release } = await openWithoutScripts(page, '/games/new');
	await page.getByLabel('Title').fill(title);
	const best = page.getByRole('group', { name: 'Best with' });
	const three = best.getByRole('button', { name: '3', exact: true });
	await three.click();
	// The button already looks pressed now.
	await expect(three).toHaveAttribute('aria-pressed', 'true');
	const four = best.getByRole('button', { name: '4', exact: true });
	await four.click();
	await four.click();
	await page.getByRole('button', { name: 'Add game' }).click();
	await release();
	await expect(page).toHaveURL(/\/games\/\d+$/);
	expect(withDb((db) => db.prepare('SELECT best_players AS best FROM games WHERE title = ?').pluck().get(title))).toBe('[3]');
});

/** The game with this title as the REST interface returns it. */
const stored = (key: string, title: string) => restOk(key, 'GET', `/games/${gameRow(title)!.id}`);

// Fields that take several names (TokenField): Enter takes a name. Without the JavaScript of the page the browser
// would submit the whole form instead, half filled in.
const nameFields = [
	{ label: 'Categories', of: (game: any) => game.categories },
	{ label: 'Tags', of: (game: any) => game.tags },
	{
		label: 'Who can explain the rules?',
		open: 'Getting started',
		of: (game: any) =>
			withDb((db) => game.explainerIds.map((id: number) => db.prepare('SELECT name FROM players WHERE id = ?').pluck().get(id)))
	}
];

for (const { label, open, of } of nameFields) {
	test(`“${label}”: names entered early are kept and do not submit the form`, async ({ page }) => {
		const { key } = await account(page);
		await newLocation(key, 'Home');
		const title = unique('Names');
		const { release } = await openWithoutScripts(page, '/games/new');
		await page.getByLabel('Title').fill(title);
		if (open) await page.getByText(open).click();
		const field = page.getByRole('combobox', { name: label });
		await field.pressSequentially('Solo');
		await field.press('Enter');
		// What was taken in stays visible, and the field is free for the next name.
		await expect(field).toHaveValue('');
		await expect(field.locator('..')).toHaveAttribute('data-early-names', 'Solo');
		expect(await page.evaluate(() => window.earlySubmits)).toEqual([]);
		// Enter in the empty field, the same name again, a comma, and a name that is not confirmed.
		await field.press('Enter');
		await field.pressSequentially('solo');
		await field.press('Enter');
		await field.pressSequentially('Second one, Third');
		await field.press('Enter');
		await field.pressSequentially('Four');
		expect(await page.evaluate(() => window.earlySubmits)).toEqual([]);

		await release();
		const remove = (name: string) => page.getByRole('button', { name: `Remove ${name}`, exact: true });
		for (const name of ['Solo', 'Second one', 'Third']) await expect(remove(name)).toHaveCount(1);
		await expect(page.getByRole('button', { name: /^Remove / })).toHaveCount(3);
		await expect(field.locator('..')).toHaveAttribute('data-early-names', '');
		await expect(field).toHaveValue('Four');
		await expect(field).toBeFocused();
		await expect(page).toHaveURL(/\/games\/new$/);
		expect(gameRow(title)).toBeUndefined();

		// The name goes on where it was left, and Enter in the empty field still submits nothing.
		await field.pressSequentially('th');
		await field.press('Enter');
		await expect(remove('Fourth')).toBeVisible();
		await field.press('Enter');
		await expect(page.getByRole('button', { name: 'Add game' })).toBeEnabled();
		expect(gameRow(title)).toBeUndefined();
		await page.getByRole('button', { name: 'Add game' }).click();
		await expect(page).toHaveURL(/\/games\/\d+$/);
		expect([...of(await stored(key, title))].sort()).toEqual(['Fourth', 'Second one', 'Solo', 'Third']);
	});
}

test('a name typed early but not confirmed stays in the field', async ({ page }) => {
	const { key } = await account(page);
	await newLocation(key, 'Home');
	const { release } = await openWithoutScripts(page, '/games/new');
	const tags = page.getByRole('combobox', { name: 'Tags' });
	await tags.pressSequentially('Sol');
	await release();
	await expect.poll(() => page.evaluate(() => window.earlyChoices === undefined)).toBe(true);
	await expect(tags).toHaveValue('Sol');
	await tags.pressSequentially('o');
	await tags.press('Enter');
	await expect(page.getByRole('button', { name: 'Remove Solo' })).toBeVisible();
});

test('text typed early in a field left since then opens no list, and Enter takes no suggestion nobody can see', async ({ page }) => {
	const { key } = await account(page);
	await newGame(key, await newLocation(key, 'Home'), { title: 'Azul', tags: ['Party'] });
	const { release } = await openWithoutScripts(page, '/games/new');
	const tags = page.getByRole('combobox', { name: 'Tags' });
	await tags.pressSequentially('Solo');
	await tags.press('Enter');
	await tags.pressSequentially('Par');
	await page.getByLabel('Title').focus();
	await release();
	await expect(page.getByRole('button', { name: 'Remove Solo' })).toBeVisible();
	await expect(tags).toHaveValue('Par');
	await expect(tags).toHaveAttribute('aria-expanded', 'false');
	await tags.focus();
	await expect(tags).toHaveAttribute('aria-expanded', 'false');
	await page.keyboard.press('Enter');
	await expect(page.getByRole('button', { name: /^Remove / })).toHaveText(['Solo', 'Par']);
});

test('Backspace in the empty field takes back the last name entered early', async ({ page }) => {
	const { key } = await account(page);
	await newLocation(key, 'Home');
	const { release } = await openWithoutScripts(page, '/games/new');
	const tags = page.getByRole('combobox', { name: 'Tags' });
	const shown = tags.locator('..');
	for (const name of ['Solo', 'Tils']) {
		await tags.pressSequentially(name);
		await tags.press('Enter');
	}
	// While there is text, it only deletes that.
	await tags.pressSequentially('X');
	await tags.press('Backspace');
	await expect(shown).toHaveAttribute('data-early-names', 'Solo, Tils');
	await tags.press('Backspace');
	await expect(shown).toHaveAttribute('data-early-names', 'Solo');
	await tags.press('Backspace');
	await expect(shown).toHaveAttribute('data-early-names', '');
	await tags.press('Backspace');
	await tags.pressSequentially('Tiles');
	await tags.press('Enter');
	await release();
	await expect(page.getByRole('button', { name: /^Remove / })).toHaveText(['Tiles']);
});

test('names entered early come on top of the chosen ones, known ones in their spelling, and go along with an early tap on “Save”', async ({ page }) => {
	const { key } = await account(page);
	const home = await newLocation(key, 'Home');
	const title = unique('Early names');
	await newGame(key, home, { title: 'Azul', tags: ['Party'] });
	const game = await newGame(key, home, { title, tags: ['Tiles'] });
	const { release } = await openWithoutScripts(page, `/games/${game.id}/edit`);
	const tags = page.getByRole('combobox', { name: 'Tags' });
	for (const name of ['TILES', 'party']) {
		await tags.pressSequentially(name);
		await tags.press('Enter');
	}
	await tags.pressSequentially('Open');
	await page.getByRole('button', { name: 'Save' }).click();
	await release();
	await expect(page).toHaveURL(new RegExp(`/games/${game.id}$`));
	expect((await stored(key, title)).tags.sort()).toEqual(['Open', 'Party', 'Tiles']);
});

test('names entered early come on top of a restored draft', async ({ page }) => {
	const { key } = await account(page);
	const game = await newGame(key, await newLocation(key, 'Home'), { title: 'Azul', tags: ['Tiles'] });
	const url = `/games/${game.id}/edit`;
	await page.goto(url);
	await page.getByRole('combobox', { name: 'Tags' }).fill('Drafted');
	await page.route(/\/games\/\d+\/edit/, (route) => (route.request().method() === 'POST' ? route.abort() : route.fallback()));
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(page.getByText('That didn’t work.')).toBeVisible();

	const { release } = await openWithoutScripts(page, url);
	const tags = page.getByRole('combobox', { name: 'Tags' });
	await tags.pressSequentially('Solo');
	await tags.press('Enter');
	await release();
	await expect(page.getByText('Your entries are still here.')).toBeVisible();
	await expect(page.getByRole('button', { name: /^Remove / })).toHaveText(['Tiles', 'Drafted', 'Solo']);
});

test('“Who played?”: a name entered early is kept and does not submit the form', async ({ page }) => {
	// Nobody can reach this field early (see the next test). It is the same component, though, so opening the
	// sheet by force shows that it would not lose anything if that ever changes.
	const { key } = await account(page);
	await newGame(key, await newLocation(key, 'Home'), { title: 'Azul' });
	const { release } = await openWithoutScripts(page, '/diary/new');
	const sheet = page.locator('dialog', { has: page.locator('form') });
	await sheet.evaluate((dialog: HTMLDialogElement) => dialog.show());
	const field = page.getByRole('combobox', { name: 'Who played?' });
	await field.pressSequentially('Eva');
	await field.press('Enter');
	await field.pressSequentially('Cem');
	expect(await page.evaluate(() => window.earlySubmits)).toEqual([]);
	await sheet.evaluate((dialog: HTMLDialogElement) => dialog.close());
	await release();
	await expect(page.getByRole('button', { name: /^Remove Eva/ })).toBeVisible();
	await expect(field).toHaveValue('Cem');
	await field.press('Enter');
	await field.press('Enter');
	await expect(page.getByRole('button', { name: /^Remove / })).toHaveCount(2);
	await expect(page).toHaveURL(/\/diary\/new$/);
});

test('a search typed early finds the games and is in the address', async ({ page }) => {
	const { key } = await account(page);
	const home = await newLocation(key, 'Home');
	for (const title of ['Azul', 'Wingspan']) await newGame(key, home, { title });
	const { release } = await openWithoutScripts(page, '/games');
	const search = page.getByRole('searchbox', { name: 'Search games' });
	await search.pressSequentially('Win');
	await release();
	await expect(page.getByRole('link', { name: /^Azul/ })).toHaveCount(0);
	await expect(search).toHaveValue('Win');
	await expect(search).toBeFocused();
	await expect(page).toHaveURL('/games?q=Win');
	await search.pressSequentially('gs');
	await expect(page).toHaveURL('/games?q=Wings');
	await expect(page.getByRole('link', { name: /^Wingspan/ })).toBeVisible();
	expect(await sameDocument(page)).toBe(true);
});

test('a visitor’s early search behind a link to a shelf finds the games as well', async ({ page }) => {
	const user = unique('early-shelf').replace(' ', '-');
	const key = keyFor(user);
	const home = await newLocation(key, 'Home');
	for (const title of ['Azul', 'Wingspan']) await newGame(key, home, { title });
	const path = linkFor(user);
	const { release } = await openWithoutScripts(page, path);
	await page.getByRole('searchbox', { name: 'Search' }).pressSequentially('Win');
	await release();
	await expect(page.getByRole('main').locator('section b')).toHaveText(['Wingspan']);
	await expect(page).toHaveURL(`${path}?q=Win`);
	expect(await sameDocument(page)).toBe(true);
});

test('an early change of the search in the address counts, also when it is emptied', async ({ page }) => {
	const { key } = await account(page);
	const home = await newLocation(key, 'Home');
	for (const title of ['Azul', 'Wingspan']) await newGame(key, home, { title });
	const { release } = await openWithoutScripts(page, '/games?q=Wing');
	const search = page.getByRole('searchbox', { name: 'Search games' });
	await search.fill('');
	await release();
	await expect(page.getByRole('link', { name: /^Azul/ })).toBeVisible();
	await expect(search).toHaveValue('');
	await expect(page).toHaveURL('/games');
});

test('the suggestions for text typed early open as soon as the page is ready', async ({ page }) => {
	const { key } = await account(page);
	await newGame(key, await newLocation(key, 'Home'), { title: 'Azul', tags: ['Party'] });
	const { release } = await openWithoutScripts(page, '/games/new');
	const tags = page.getByRole('combobox', { name: 'Tags' });
	await tags.pressSequentially('par');
	await release();
	await expect(page.getByRole('listbox', { name: /^Suggestions/ }).getByRole('option')).toHaveText(['Party', 'Create “par”']);
	await tags.press('Enter');
	await expect(page.getByRole('button', { name: 'Remove Party' })).toBeVisible();
});

test('an early tap on “What shall we play?” opens the sheet, with the choices made before', async ({ page }) => {
	const { key } = await account(page);
	await newGame(key, await newLocation(key, 'Home'), { title: 'Azul', minPlayers: 2, maxPlayers: 4 });
	const { release } = await openWithoutScripts(page, '/games');
	await page.getByRole('radio', { name: '7' }).check();
	const ask = page.getByRole('button', { name: 'What shall we play?' });
	await ask.click();
	await ask.click();
	await release();
	const sheet = page.getByRole('dialog', { name: 'What shall we play?' });
	await expect(sheet.getByText('None of your games is for seven players.')).toBeVisible();
	await sheet.getByRole('button', { name: 'Close' }).click();
	await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('an early tap on a button that asks first only asks', async ({ page }) => {
	const { key } = await account(page);
	const { release } = await openWithoutScripts(page, '/more/access');
	await page.getByRole('button', { name: /^Revoke: / }).click();
	await release();
	await expect(page.getByRole('button', { name: 'Yes, revoke' })).toBeVisible();
	await restOk(key, 'GET', '/games');
});

test('going back before the reloaded page is ready shows the page of that address', async ({ page }) => {
	const { key } = await account(page);
	await newGame(key, await newLocation(key, 'Home'), { title: 'Azul' });
	await page.goto('/games');
	await page.waitForFunction(() => window.earlySubmits === undefined);
	// Inside the app, so that both addresses belong to one document: going back then loads nothing by itself.
	await page.getByRole('navigation').getByRole('link', { name: 'Diary' }).filter({ visible: true }).first().click();
	const heading = page.getByRole('heading', { level: 1 });
	await expect(heading).toHaveText('Diary');
	const { release } = await openWithoutScripts(page);
	await expect(heading).toHaveText('Diary');
	await page.goBack({ waitUntil: 'commit' });
	await expect(page).toHaveURL('/games');
	await expect(heading).toHaveText('Games');
	await release();
	await expect(heading).toHaveText('Games');
	await page.goForward();
	await expect(page).toHaveURL('/diary');
	await expect(heading).toHaveText('Diary');
});

test('text typed early does not replace the other text of a restored draft', async ({ page }) => {
	const { key } = await account(page);
	const game = await newGame(key, await newLocation(key, 'Home'), { title: 'Azul' });
	const url = `/games/${game.id}/edit`;
	await page.goto(url);
	const title = page.getByLabel('Title');
	await title.fill('Azul Mini');
	await page.route(/\/games\/\d+\/edit/, (route) => (route.request().method() === 'POST' ? route.abort() : route.fallback()));
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(page.getByText('That didn’t work.')).toBeVisible();

	const { release } = await openWithoutScripts(page, url);
	await title.pressSequentially('X');
	await release();
	await expect(page.getByText('Your entries are still here.')).toBeVisible();
	await expect(title).toHaveValue('Azul Mini');
});

test('text selected early stays selected, so that typing replaces it', async ({ page }) => {
	const { key } = await account(page);
	const game = await newGame(key, await newLocation(key, 'Home'), { title: 'Azul' });
	const { release } = await openWithoutScripts(page, `/games/${game.id}/edit`);
	const title = page.getByLabel('Title');
	await title.selectText();
	await release();
	await expect.poll(() => page.evaluate(() => window.earlyChoices === undefined)).toBe(true);
	await page.keyboard.insertText('Azul Mini');
	await expect(title).toHaveValue('Azul Mini');
});

test('a selection made early is not applied to the other text of a restored draft', async ({ page }) => {
	const { key } = await account(page);
	const game = await newGame(key, await newLocation(key, 'Home'), { title: 'Azul' });
	const url = `/games/${game.id}/edit`;
	await page.goto(url);
	const title = page.getByLabel('Title');
	await title.fill('Azul Mini');
	await page.route(/\/games\/\d+\/edit/, (route) => (route.request().method() === 'POST' ? route.abort() : route.fallback()));
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(page.getByText('That didn’t work.')).toBeVisible();

	const { release } = await openWithoutScripts(page, url);
	await title.selectText();
	await release();
	await expect(page.getByText('Your entries are still here.')).toBeVisible();
	await expect(title).toHaveValue('Azul Mini');
	await page.keyboard.insertText('!');
	await expect(title).toHaveValue('Azul Mini!');
});

test('the form for plays cannot be used before the page is ready', async ({ page }) => {
	// It is in the sheet, which only opens with JavaScript. That is why there is no early choice there that
	// could be lost; the choices of the form (game, location, players) go through the same restoring
	// as the game form (tests/unit/early-submit.test.ts).
	const { key } = await account(page);
	await newGame(key, await newLocation(key, 'Home'), { title: 'Azul' });
	const { release } = await openWithoutScripts(page, '/diary/new');
	await expect(page.getByLabel('Game', { exact: true })).toBeHidden();
	await release();
	await expect(page.getByRole('dialog', { name: 'Log a play' }).getByLabel('Game', { exact: true })).toBeVisible();
});

test('a checkbox ticked early stays ticked', async ({ page }) => {
	await account(page);
	const { release } = await openWithoutScripts(page, '/more/access');
	const box = page.getByLabel('Read only');
	await box.check();
	await release();
	await expect(box).toBeChecked();
	await page.getByLabel('What is the key for?').fill('Reading key');
	await page.getByRole('button', { name: 'Create key' }).click();
	await expect(page.getByText(/^brb_/)).toBeVisible();
	await expect(page.getByText('Reading key', { exact: true }).first()).toBeVisible();
	await page.getByRole('button', { name: 'Done' }).click();
	await expect(page.getByRole('main')).toContainText('Reading key');
	await expect(page.getByRole('main')).toContainText('Read only, created on');
});

test('a location chosen early when restoring an archived game counts', async ({ page }) => {
	const { key } = await account(page);
	const home = await newLocation(key, 'AAA');
	const basement = await newLocation(key, 'Basement');
	const title = unique('Shelved early');
	const game = await newGame(key, home, { title });
	await restOk(key, 'POST', `/games/${game.id}/archive`);
	// Only if the location was deleted does a new one have to be chosen when restoring.
	withDb((db) => db.prepare('UPDATE games SET location_id = NULL WHERE id = ?').run(game.id));
	const { release } = await openWithoutScripts(page, '/more/archive');
	await page.getByLabel('Location').selectOption('Basement');
	await page.getByRole('button', { name: `Restore: ${title}` }).click();
	await release();
	await expect.poll(() => gameRow(title)?.locationId).toBe(basement);
});

// If the page's JavaScript never loads (connection gone, file missing), forms are not dead: after a
// loading error or a few seconds they are sent the way they would be without JavaScript.
test.describe('when the JavaScript never becomes ready', () => {
	// The tests abort the loading themselves.
	test.use({ expectedErrors: /Failed to fetch dynamically imported module/ });

	test('a loading error sends the early tap immediately without JavaScript', async ({ page }) => {
		await account(page);
		const name = unique('Without');
		await page.route('**/_app/**/*.js', (route) => route.abort());
		await page.goto('/games');
		await page.getByLabel('Name of the location').fill(name);
		await page.getByRole('button', { name: 'Add location' }).click();
		await expect.poll(() => locationCount(name)).toBe(1);
		await expect(page.getByRole('link', { name: 'Add game' })).toBeVisible();
	});

	test('names entered early go along, also those entered after the loading error', async ({ page }) => {
		const { key } = await account(page);
		await newLocation(key, 'Home');
		const title = unique('No scripts');
		await page.route('**/_app/**/*.js', (route) => route.abort());
		await page.goto('/games/new');
		await expect.poll(() => page.evaluate(() => !window.earlySubmits)).toBe(true);
		await page.getByLabel('Title').fill(title);
		const tags = page.getByRole('combobox', { name: 'Tags' });
		await tags.pressSequentially('Sollo');
		await tags.press('Enter');
		// Nothing else can take back a typo here.
		await tags.press('Backspace');
		for (const name of ['Solo', 'solo']) {
			await tags.pressSequentially(name);
			await tags.press('Enter');
		}
		await tags.pressSequentially('Tiles,Open');
		await expect(tags).toHaveValue('Open');
		expect(gameRow(title)).toBeUndefined();
		await page.getByRole('button', { name: 'Add game' }).click();
		await expect.poll(() => gameRow(title)).toBeTruthy();
		expect((await stored(key, title)).tags.sort()).toEqual(['Open', 'Solo', 'Tiles']);
	});

	test('names entered before the loading error go along with the early tap, in one game', async ({ page }) => {
		const { key } = await account(page);
		await newLocation(key, 'Home');
		const title = unique('Given up');
		await openWithoutScripts(page, '/games/new');
		await page.getByLabel('Title').fill(title);
		const tags = page.getByRole('combobox', { name: 'Tags' });
		await tags.pressSequentially('Solo');
		await tags.press('Enter');
		await tags.pressSequentially('Tiles,Open');
		await page.getByRole('button', { name: 'Add game' }).click();
		expect(gameRow(title)).toBeUndefined();
		await page.evaluate(() => {
			const script = document.createElement('script');
			script.src = '/does-not-exist.js';
			document.head.append(script);
		});
		await expect(page).toHaveURL(/\/games\/\d+$/);
		expect(withDb((db) => db.prepare('SELECT COUNT(*) FROM games WHERE title = ?').pluck().get(title))).toBe(1);
		expect((await stored(key, title)).tags.sort()).toEqual(['Open', 'Solo', 'Tiles']);
	});

	test('signing out works then too', async ({ page }) => {
		await account(page);
		await page.route('**/_app/**/*.js', (route) => route.abort());
		await page.goto('/more');
		await page.getByRole('button', { name: 'Sign out' }).click();
		await expect(page).toHaveURL(new RegExp(`^${provider}/interaction/`));
	});

	test('a form submitted after the loading error is sent right away', async ({ page }) => {
		await account(page);
		const name = unique('Late');
		await page.route('**/_app/**/*.js', (route) => route.abort());
		await page.goto('/games');
		// The loading error is there before anybody taps.
		await expect.poll(() => page.evaluate(() => !(window as any).earlySubmits)).toBe(true);
		await page.getByLabel('Name of the location').fill(name);
		await page.getByRole('button', { name: 'Add location' }).click();
		await expect.poll(() => locationCount(name)).toBe(1);
	});

	test('if the JavaScript hangs, the tap is sent after a few seconds', async ({ page }) => {
		await account(page);
		const name = unique('Hanging');
		await page.clock.install();
		let hold!: () => void;
		const forever = new Promise<void>((resolve) => (hold = resolve));
		await page.route('**/_app/**/*.js', async (route) => {
			await forever;
			await route.abort();
		});
		await page.goto('/games', { waitUntil: 'commit' });
		await page.getByLabel('Name of the location').fill(name);
		await page.getByRole('button', { name: 'Add location' }).click();
		await expect(page.getByRole('button', { name: 'Add location' })).toBeDisabled();
		expect(locationCount(name)).toBe(0);
		await page.clock.fastForward(4_000);
		expect(locationCount(name)).toBe(0);
		await page.clock.fastForward(10_000);
		await expect.poll(() => locationCount(name)).toBe(1);
		hold();
	});

	test('a loading error after which the page becomes ready after all keeps early choices and makes buttons honest again', async ({ page }) => {
		const { key } = await account(page);
		await newLocation(key, 'AAA');
		const { release } = await openWithoutScripts(page, '/games/new');
		const played = page.getByLabel('Played before the app?');
		await played.selectOption('Yes');
		const three = page.getByRole('group', { name: 'Best with' }).getByRole('button', { name: '3', exact: true });
		await three.click();
		// The button already looks pressed now, although it does nothing yet.
		await expect(three).toHaveAttribute('aria-pressed', 'true');

		// Another file of the page cannot be loaded: the page gives up but is not dead yet.
		await page.evaluate(() => {
			const script = document.createElement('script');
			script.src = '/does-not-exist.js';
			document.head.append(script);
		});
		await expect.poll(() => page.evaluate(() => !(window as any).earlySubmits)).toBe(true);

		// The button shows again what counts: nothing pressed. The choice in the list stays remembered, the button does not.
		await expect(three).toHaveAttribute('aria-pressed', 'false');
		expect(await page.evaluate(() => (window as any).earlyChoices.map((choice: { kind: string }) => choice.kind))).toEqual(['select']);
		// Another press changes nothing as long as nothing listens to it.
		await three.click();
		await expect(three).toHaveAttribute('aria-pressed', 'false');

		// If the page does become ready now, the choice returns, and the page matches what is visible.
		await release();
		await expect.poll(() => page.evaluate(() => (window as any).earlyChoices === undefined)).toBe(true);
		await expect(played).toHaveValue('yes');
		await expect(three).toHaveAttribute('aria-pressed', 'false');
		await three.click();
		await expect(three).toHaveAttribute('aria-pressed', 'true');
		const title = unique('After the loading error');
		await page.getByLabel('Title').fill(title);
		await page.getByRole('button', { name: 'Add game' }).click();
		await expect(page).toHaveURL(/\/games\/\d+$/);
		expect(gameRow(title)?.playedBefore).toBe(1);
		expect(withDb((db) => db.prepare('SELECT best_players FROM games WHERE title = ?').pluck().get(title))).toBe('[3]');
	});

	test('a loading error after which the page becomes ready after all keeps an early search, but a tap does nothing any more', async ({ page }) => {
		const { key } = await account(page);
		await newGame(key, await newLocation(key, 'Home'), { title: 'Azul' });
		const { release } = await openWithoutScripts(page, '/games');
		await page.getByRole('searchbox', { name: 'Search games' }).fill('Wingspan');
		await page.getByRole('button', { name: 'What shall we play?' }).click();
		await page.evaluate(() => {
			const script = document.createElement('script');
			script.src = '/does-not-exist.js';
			document.head.append(script);
		});
		await expect.poll(() => page.evaluate(() => !window.earlySubmits)).toBe(true);
		await release();
		await expect(page.getByRole('heading', { name: 'No game fits' })).toBeVisible();
		await expect(page.getByRole('dialog')).toHaveCount(0);
	});

	test('the form for keys stays locked', async ({ page }) => {
		await account(page);
		await page.route('**/_app/**/*.js', (route) => route.abort());
		await page.goto('/more/access');
		const button = page.getByRole('button', { name: 'Create key' });
		await expect(button).toBeDisabled();
		const name = page.getByLabel('What is the key for?');
		await name.fill('Lost');
		await name.press('Enter');
		await page.waitForTimeout(500);
		await expect(button).toBeDisabled();
		expect(
			withDb((db) => (db.prepare("SELECT COUNT(*) AS n FROM api_keys WHERE name = 'Lost'").get() as { n: number }).n)
		).toBe(0);
	});
});
