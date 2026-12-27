import type { Request } from '@playwright/test';
import { expect, test, type Page } from '../support/test';
import { freshUser, keyFor, newGame, newLocation, restOk, signInAs, unique } from '../support/api';
import { visit } from '../support/ready';

// Entries are not lost without a question, whichever way somebody leaves: the browser's Back, the arrow, a link or
// closing the tab. And nobody is asked who saves, or whose entries are kept as a draft.

async function account(page: Page) {
	const user = unique('leave').replace(' ', '-');
	await signInAs(page.context(), user);
	return keyFor(user);
}

const phone = { width: 390, height: 800 };
const question = (page: Page) => page.getByRole('dialog', { name: 'Discard your entries?' });
const section = (page: Page, name: string) => page.getByRole('navigation', { name: 'Sections' }).getByRole('link', { name });
const back = (page: Page) => page.evaluate(() => history.back());

/** The browser's own questions on leaving the document; each is answered with “Leave”. */
function browserQuestions(page: Page): string[] {
	const asked: string[] = [];
	page.on('dialog', (dialog) => {
		asked.push(dialog.type());
		void dialog.accept();
	});
	return asked;
}

test('the browser’s Back asks before a play being logged is lost', async ({ page }) => {
	const key = await account(page);
	await newGame(key, await newLocation(key), { title: 'Azul' });
	await page.setViewportSize(phone);
	await visit(page, '/more');
	await section(page, 'Diary').click();
	await page.getByRole('main').getByRole('link', { name: 'Log a play' }).first().click();
	const note = page.getByRole('dialog', { name: 'Log a play' }).getByLabel('Note');
	await note.fill('Important');
	// Every time anew, and the address stays that of the form.
	for (let n = 0; n < 2; n++) {
		await back(page);
		await expect(question(page)).toBeVisible();
		await expect(page).toHaveURL('/diary/new');
		await question(page).getByRole('button', { name: 'Keep editing' }).click();
		await expect(question(page)).toHaveCount(0);
		await expect(note).toHaveValue('Important');
	}
	await back(page);
	await question(page).getByRole('button', { name: 'Discard' }).click();
	await expect(page).toHaveURL('/diary');
	await expect(page.getByRole('dialog')).toHaveCount(0);
	// Nothing has been added to the history on the way.
	await back(page);
	await expect(page).toHaveURL('/more');
});

test('Back closes a sheet without entries at once, also after an earlier question', async ({ page }) => {
	const key = await account(page);
	await newLocation(key, 'Home');
	await newLocation(key, 'Basement');
	await visit(page, '/more/locations');
	const row = page.getByRole('main').getByRole('link', { name: /Basement/ });
	const sheet = page.getByRole('dialog', { name: 'Basement' });
	await row.click();
	await sheet.getByLabel('Name').fill('Cabin');
	await back(page);
	await question(page).getByRole('button', { name: 'Discard' }).click();
	await expect(page.getByRole('dialog')).toHaveCount(0);
	await row.click();
	await expect(sheet).toBeVisible();
	await back(page);
	await expect(page.getByRole('dialog')).toHaveCount(0);
	await expect(page).toHaveURL('/more/locations');
	// The answer from before does not count for new entries.
	await row.click();
	await sheet.getByLabel('Name').fill('Attic');
	await back(page);
	await expect(question(page)).toBeVisible();
});

for (const form of ['new', 'edit', 'expansion'] as const) {
	test(`leaving the form asks if something was changed: ${form}`, async ({ page }) => {
		// Eight ways out of the form, half of them twice.
		test.slow();
		const key = await account(page);
		const game = await newGame(key, await newLocation(key), { title: 'Azul', minPlayers: 2, categories: ['Family', 'Abstract'], note: 'One\nTwo' });
		const [from, path, field, target] = {
			new: ['/games', '/games/new', 'Title', '/games'],
			edit: [`/games/${game.id}`, `/games/${game.id}/edit`, 'Title', `/games/${game.id}`],
			expansion: [`/games/${game.id}`, `/games/${game.id}/expansions/new`, 'Name', `/games/${game.id}`]
		}[form];
		const open = async () => {
			await visit(page, from);
			if (form === 'new') await page.getByRole('link', { name: 'Add game' }).click();
			else if (form === 'edit') await page.getByRole('dialog').getByRole('link', { name: 'Edit', exact: true }).click();
			else {
				const link = page.getByRole('dialog').locator('a[href*="/expansions/new"]');
				// The app remembers which parts are open: a click could close it.
				await link.evaluate((element) => (element.closest('details')!.open = true));
				await link.click();
			}
			await expect(page).toHaveURL(path);
		};
		const input = page.getByLabel(field, { exact: true });
		await open();
		await input.fill('Something else');
		const ways: [string, () => Promise<unknown>, string][] = [
			['Cancel', () => page.getByRole('link', { name: 'Cancel' }).click(), target],
			['the arrow', () => page.getByRole('main').getByRole('link', { name: /^Back: / }).click(), target],
			['a link', () => section(page, 'Diary').click(), '/diary'],
			['Back', () => back(page), from]
		];
		for (const [name, leave] of ways) {
			await leave();
			await expect(question(page), name).toBeVisible();
			await question(page).getByRole('button', { name: 'Keep editing' }).click();
			await expect(question(page)).toHaveCount(0);
			await expect(page).toHaveURL(path);
			await expect(input).toHaveValue('Something else');
		}
		for (const [name, leave, to] of ways) {
			await leave();
			await question(page).getByRole('button', { name: 'Discard' }).click();
			await expect(page, name).toHaveURL(to);
			await expect(question(page)).toHaveCount(0);
			// Nothing came back, and with nothing changed nobody asks.
			await open();
			await expect(input).toHaveValue(form === 'edit' ? 'Azul' : '');
			await leave();
			await expect(page, name).toHaveURL(to);
			await open();
			await input.fill('Something else');
		}
		// Put back by hand, it is unchanged too.
		await input.fill(form === 'edit' ? 'Azul' : '');
		await section(page, 'Diary').click();
		await expect(page).toHaveURL('/diary');
	});
}

test('closing the tab lets the browser ask, but only with entries', async ({ page, context }) => {
	const key = await account(page);
	const game = await newGame(key, await newLocation(key), { title: 'Azul' });
	const second = await context.newPage();
	for (const [tab, changed] of [[page, true], [second, false]] as const) {
		await visit(tab, `/games/${game.id}/edit`);
		// Browsers only ask if the page has been used.
		await tab.getByLabel('Title').click();
		if (changed) await tab.getByLabel('Title').fill('Azul 2');
		const asked = browserQuestions(tab);
		const closed = tab.waitForEvent('close');
		await tab.close({ runBeforeUnload: true });
		await closed;
		expect(asked).toEqual(changed ? ['beforeunload'] : []);
	}
});

test('saving, an expired sign-in, another language and an update ask nothing', async ({ page, context }) => {
	const user = freshUser('leave-quiet');
	await signInAs(context, user);
	const key = keyFor(user);
	const game = await newGame(key, await newLocation(key, 'Home'), { title: 'Azul' });
	const asked = browserQuestions(page);
	const edit = `/games/${game.id}/edit`;
	const title = page.getByLabel('Title', { exact: true });
	const save = page.getByRole('button', { name: 'Save' });

	await visit(page, edit);
	await title.fill('Azul 2');
	await save.click();
	await expect(page).toHaveURL(`/games/${game.id}`);
	await expect(page.getByRole('status').filter({ hasText: 'Saved.' })).toBeVisible();

	// The sign-in has expired: the way leads to the sign-in, and the draft is back afterwards.
	await visit(page, edit);
	await title.fill('Azul 3');
	await context.clearCookies({ name: 'brb_session' });
	const login = page.waitForRequest((request) => request.url().includes('/auth/login'));
	await save.click();
	await login;
	await expect(page).not.toHaveURL(edit);
	await signInAs(context, user);
	await visit(page, edit);
	await expect(title).toHaveValue('Azul 3');

	// The language was changed on another device: a rejected form loads the page anew and brings back the draft.
	await title.fill('');
	await restLanguage(context, 'de');
	await save.click();
	await expect(page.getByText(/Deine Eingaben sind noch da/)).toBeVisible();
	await restLanguage(context, 'en');
	expect(asked).toEqual([]);
	// Here somebody really leaves.
	await visit(page, '/diary');
	expect(asked.splice(0)).toEqual(['beforeunload']);

	// An update: the app cannot load the next page and takes it from the server as a whole.
	await visit(page, edit);
	await title.fill('Azul 4');
	await page.route('**/_app/version.json', (route) => route.fulfill({ json: { version: 'newer' } }));
	await page.route(`**/games/${game.id}/__data.json*`, (route) => route.fulfill({ status: 500, body: '' }));
	await page.evaluate(() => Object.assign(window, { old: true }));
	await save.click();
	await expect(page).toHaveURL(`/games/${game.id}`);
	await expect.poll(() => page.evaluate(() => 'old' in window)).toBe(false);
	await expect(page.getByRole('dialog', { name: 'Azul 4' })).toBeVisible();
	expect((await restOk(key, 'GET', `/games/${game.id}`)).title).toBe('Azul 4');
	expect(asked).toEqual([]);
});

test('saving asks nothing either if the next page has to be loaded as a whole', async ({ page, context }) => {
	const user = freshUser('leave-whole');
	await signInAs(context, user);
	const key = keyFor(user);
	const game = await newGame(key, await newLocation(key, 'Home'), { title: 'Azul' });
	const asked = browserQuestions(page);
	// The language was changed on another device, which the page only learns with the answer.
	for (const [path, field, name, other] of [
		[`/diary/new?game=${game.id}`, /^(Note|Notiz)/, 'Log a play', 'de'],
		[`/games/${game.id}/expansions/new`, /^Name/, 'Erweiterung hinzufügen', 'en']
	] as const) {
		await visit(page, path);
		await page.getByLabel(field).fill('Something');
		await restLanguage(context, other);
		await page.evaluate(() => Object.assign(window, { old: true }));
		await page.getByRole('button', { name }).click();
		await expect(page.locator('html')).toHaveAttribute('lang', other);
		await expect(page).not.toHaveURL(path);
		expect(await page.evaluate(() => 'old' in window)).toBe(false);
	}
	expect(asked).toEqual([]);
	expect((await restOk(key, 'GET', '/plays')).plays).toMatchObject([{ note: 'Something' }]);
});

/** Chooses the language in a tab of its own. */
async function restLanguage(context: import('@playwright/test').BrowserContext, language: 'de' | 'en') {
	const other = await context.newPage();
	await visit(other, '/more');
	const heading = other.getByRole('heading', { level: 1 });
	await other.getByRole('radio', { name: language === 'de' ? 'Deutsch' : 'English' }).locator('..').click();
	await expect(heading).toHaveText(language === 'de' ? 'Meins' : 'My stuff');
	await other.close();
}

test('a new key asks before the page is left, until “Done”', async ({ page }) => {
	await account(page);
	await page.setViewportSize(phone);
	await visit(page, '/more');
	await page.getByRole('link', { name: /Connect agent/ }).click();
	const create = async () => {
		await page.getByLabel('What is the key for?').fill('Kitchen');
		await page.getByRole('button', { name: 'Create key', exact: true }).click();
		await expect(page.getByRole('heading', { name: 'Your new key “Kitchen”' })).toBeVisible();
	};
	await create();
	const leaving = page.getByRole('dialog', { name: 'Leave without the key?' });
	for (const leave of [() => section(page, 'Games').click(), () => page.getByRole('link', { name: 'Back: My stuff' }).click(), () => back(page)]) {
		await leave();
		await expect(leaving).toContainText('It won’t be shown again.');
		await leaving.getByRole('button', { name: 'Stay here' }).click();
		await expect(leaving).toHaveCount(0);
		await expect(page.getByRole('heading', { name: 'Your new key “Kitchen”' })).toBeVisible();
	}
	await section(page, 'Games').click();
	await leaving.getByRole('button', { name: 'Leave' }).click();
	await expect(page).toHaveURL('/games');

	await visit(page, '/more/access');
	await create();
	await page.getByRole('button', { name: 'Done' }).click();
	await section(page, 'Games').click();
	await expect(page).toHaveURL('/games');
});

/** Holds back what is sent to the server until `release`, which lets it through or makes it fail. */
async function holdSending(page: Page) {
	let decide!: (fail: boolean) => void;
	const decision = new Promise<boolean>((resolve) => (decide = resolve));
	let sent = false;
	await page.route(/./, async (route) => {
		if (route.request().method() !== 'POST') return route.fallback();
		sent = true;
		await ((await decision) ? route.abort() : route.continue()).catch(() => {});
	});
	return {
		decide,
		sent: () => expect.poll(() => sent).toBe(true),
		release: async (fail = false) => {
			const posted = { predicate: (request: Request) => request.method() === 'POST' };
			const over = fail ? page.waitForEvent('requestfailed', posted) : page.waitForEvent('requestfinished', posted);
			decide(fail);
			await over;
			await page.unrouteAll({ behavior: 'wait' });
		}
	};
}

test('leaving asks while a key is being created or rotated, since its secret would never be seen', async ({ page }) => {
	await account(page);
	await page.setViewportSize(phone);
	// From within the app, so that the browser's Back stays in it.
	await visit(page, '/more');
	await page.getByRole('link', { name: /Connect agent/ }).click();
	const early = page.getByRole('dialog', { name: 'Leave before you see the key?' });
	const shown = page.getByRole('heading', { name: 'Your new key “Kitchen”' });
	const name = page.getByLabel('What is the key for?');
	const create = page.getByRole('button', { name: 'Create key', exact: true });

	// It fails while the question is open: the question goes, the entries are still there.
	let held = await holdSending(page);
	await name.fill('Kitchen');
	await create.click();
	await held.sent();
	await section(page, 'Games').click();
	await expect(early).toContainText('It is being created right now.');
	await held.release(true);
	await expect(page.getByRole('dialog')).toHaveCount(0);
	await expect(name).toHaveValue('Kitchen');

	// The answer comes while the question is open: it is now about the key that can be read.
	held = await holdSending(page);
	await create.click();
	await held.sent();
	await back(page);
	await expect(early).toBeVisible();
	await held.release();
	const leaving = page.getByRole('dialog', { name: 'Leave without the key?' });
	await leaving.getByRole('button', { name: 'Stay here' }).click();
	await expect(page.getByRole('group', { name: 'Your new key “Kitchen”' })).toBeFocused();
	await page.getByRole('button', { name: 'Done' }).click();

	held = await holdSending(page);
	await page.getByRole('button', { name: 'Rotate: Kitchen' }).click();
	await page.getByRole('button', { name: 'Yes, rotate' }).click();
	await held.sent();
	await page.getByRole('link', { name: 'Back: My stuff' }).click();
	await expect(early).toContainText('The old key is being replaced right now.');
	await early.getByRole('button', { name: 'Stay here' }).click();
	await held.release();
	await expect(shown).toBeVisible();
	await page.getByRole('button', { name: 'Done' }).click();

	// Whoever wants to go anyway gets there.
	held = await holdSending(page);
	await name.fill('Script');
	await create.click();
	await held.sent();
	await section(page, 'Games').click();
	await early.getByRole('button', { name: 'Leave' }).click();
	await expect(page).toHaveURL('/games');
	await held.release();
});

test('no second key can be asked for while one is on its way', async ({ page }) => {
	const key = await account(page);
	await visit(page, '/more/access');
	const name = page.getByLabel('What is the key for?');
	const create = page.getByRole('button', { name: 'Create key', exact: true });
	await name.fill('One');
	await create.click();
	await page.getByRole('button', { name: 'Done' }).click();

	const held = await holdSending(page);
	await name.fill('Two');
	await create.click();
	await held.sent();
	const rotate = page.getByRole('button', { name: 'Rotate: One' });
	await expect(rotate).toHaveAttribute('aria-disabled', 'true');
	// `force`: a locked button can still be pressed.
	await rotate.click({ force: true });
	await expect(page.getByRole('button', { name: 'Yes, rotate' })).toHaveCount(0);
	await held.release();
	await expect(page.getByRole('heading', { name: 'Your new key “Two”' })).toBeVisible();
	await restOk(key, 'GET', '/games');
});

test('a key that has been seen is not asked about while the list is still loading', async ({ page }) => {
	await account(page);
	await page.setViewportSize(phone);
	await visit(page, '/more/access');
	let open!: () => void;
	const gate = new Promise<void>((resolve) => (open = resolve));
	await page.route(/\/more\/access\/__data\.json/, async (route) => {
		await gate;
		await route.continue().catch(() => {});
	});
	await page.getByLabel('What is the key for?').fill('Kitchen');
	await page.getByRole('button', { name: 'Create key', exact: true }).click();
	await page.getByRole('button', { name: 'Done' }).click();
	await section(page, 'Games').click();
	await expect(page).toHaveURL('/games');
	await expect(page.getByRole('dialog')).toHaveCount(0);
	open();
});

test('an error that arrives while the question is open gets the focus', async ({ page }) => {
	await account(page);
	await page.setViewportSize(phone);
	await visit(page, '/more/access');
	const held = await holdSending(page);
	await page.getByRole('button', { name: 'Create key', exact: true }).click();
	await held.sent();
	await section(page, 'Games').click();
	await expect(page.getByRole('dialog', { name: 'Leave before you see the key?' })).toBeVisible();
	await held.release();
	await expect(page.getByRole('dialog')).toHaveCount(0);
	await expect(page.getByLabel('What is the key for?')).toBeFocused();
});

/** In the live region only where it was read out first; after a change of page it stands beside it. */
const lost = (page: Page) => page.getByText('What you entered wasn’t saved');

/** Opens a form as a link does, without loading the page as a whole, so that Back stays within the app. */
async function openWithin(page: Page, path: string) {
	await visit(page, '/more');
	await page.getByRole('main').evaluate((main, href) => {
		const link = Object.assign(document.createElement('a'), { href });
		main.append(link);
		link.click();
		link.remove();
	}, path);
	await expect(page).toHaveURL(path);
}

for (const form of ['new game', 'game', 'expansion', 'play'] as const) {
	test(`nobody is asked while the entries are being sent, and nobody is brought back: ${form}`, async ({ page }) => {
		test.slow();
		const key = await account(page);
		const game = await newGame(key, await newLocation(key), { title: 'Azul' });
		const { path, field, button, saved } = {
			'new game': { path: '/games/new', field: 'Title', button: 'Add game', saved: async (text: string) => (await restOk(key, 'GET', '/games')).games.some(({ title }: { title: string }) => title === text) },
			game: { path: `/games/${game.id}/edit`, field: 'Title', button: 'Save', saved: async (text: string) => (await restOk(key, 'GET', `/games/${game.id}`)).title === text },
			expansion: { path: `/games/${game.id}/expansions/new`, field: 'Name', button: 'Add expansion', saved: async (text: string) => (await restOk(key, 'GET', `/games/${game.id}`)).expansions.some(({ name }: { name: string }) => name === text) },
			play: { path: `/diary/new?game=${game.id}`, field: 'Note', button: 'Log a play', saved: async (text: string) => (await restOk(key, 'GET', '/plays')).plays.some(({ note }: { note: string }) => note === text) }
		}[form];
		const input = page.getByLabel(field, { exact: form !== 'play' });
		const cancel = () => (form === 'play' ? page.getByRole('button', { name: 'Cancel' }) : page.getByRole('link', { name: 'Cancel' })).click();
		const ways: [string, () => Promise<unknown>][] = [['Cancel', cancel], ['Back', () => back(page)]];
		if (form !== 'play') ways.push(['a link', () => section(page, 'Stats').click()]);

		for (const [name, leave] of ways) {
			await openWithin(page, path);
			await input.fill(`By ${name}`);
			const sending = await holdSending(page);
			await page.getByRole('button', { name: button, exact: true }).click();
			await sending.sent();
			await leave();
			await expect(page, name).not.toHaveURL(path);
			await expect(question(page), name).toHaveCount(0);
			const there = page.url();
			await sending.release();
			await expect.poll(() => saved(`By ${name}`), name).toBe(true);
			await page.waitForTimeout(300);
			expect(page.url(), name).toBe(there);
			await expect(lost(page)).toHaveCount(0);
		}

		// What was entered after sending is not on its way.
		await visit(page, path);
		await input.fill('Sent');
		const sending = await holdSending(page);
		await page.getByRole('button', { name: button, exact: true }).click();
		await sending.sent();
		await input.fill('Sent and changed');
		await cancel();
		await expect(question(page)).toBeVisible();
		await question(page).getByRole('button', { name: 'Keep editing' }).click();
		await sending.release(true);
		await expect(page.getByRole('alert')).toContainText('Your entries are still here.');
		// The answer is there: now leaving loses something again.
		await cancel();
		await expect(question(page)).toBeVisible();
	});

	test(`entries that could not be saved after leaving are reported and can be opened again: ${form}`, async ({ page }) => {
		const key = await account(page);
		const game = await newGame(key, await newLocation(key), { title: 'Azul' });
		const [path, field, button] = {
			'new game': ['/games/new', 'Title', 'Add game'],
			game: [`/games/${game.id}/edit`, 'Title', 'Save'],
			expansion: [`/games/${game.id}/expansions/new`, 'Name', 'Add expansion'],
			play: [`/diary/new?game=${game.id}`, 'Note', 'Log a play']
		}[form];
		const input = page.getByLabel(field, { exact: form !== 'play' });
		await visit(page, path);
		await input.fill('Entered');
		const sending = await holdSending(page);
		await page.getByRole('button', { name: button, exact: true }).click();
		await sending.sent();
		await (form === 'play' ? page.getByRole('button', { name: 'Cancel' }) : page.getByRole('link', { name: 'Cancel' })).click();
		await expect(page).not.toHaveURL(path);
		await sending.release(true);
		await expect(lost(page)).toBeVisible();
		// It stays on other pages, unlike other messages, until it is dismissed or the form is open again.
		if (await page.getByRole('dialog').count()) await page.keyboard.press('Escape');
		await expect(page.getByRole('dialog')).toHaveCount(0);
		await section(page, 'My stuff').click();
		await expect(page).toHaveURL('/more');
		await expect(lost(page)).toBeVisible();
		await page.getByRole('link', { name: 'Open the form again' }).click();
		await expect(page).toHaveURL(path);
		await expect(lost(page)).toHaveCount(0);
		await expect(input).toHaveValue('Entered');
		await expect(page.getByText('Your entries are still here. Save them again.')).toBeVisible();
		await page.getByRole('button', { name: button, exact: true }).click();
		await expect(page).not.toHaveURL(path);
		await expect.poll(async () => {
			const { games } = await restOk(key, 'GET', '/games');
			const { plays } = await restOk(key, 'GET', '/plays');
			return JSON.stringify([games, plays]).split('"Entered"').length - 1;
		}).toBe(1);
		// Done with: the form is empty the next time.
		await visit(page, path);
		await expect(input).toHaveValue(form === 'game' ? 'Entered' : '');
		await expect(page.getByText('Your entries are still here. Save them again.')).toHaveCount(0);
	});
}

test('a name that is being sent is not asked about', async ({ page }) => {
	const key = await account(page);
	await newLocation(key, 'Basement');
	await visit(page, '/more/locations');
	await page.getByRole('main').getByRole('link', { name: /Basement/ }).click();
	const sheet = page.getByRole('dialog', { name: 'Basement' });
	await sheet.getByLabel('Name').fill('Cabin');
	const sending = await holdSending(page);
	await sheet.getByRole('button', { name: 'Save' }).click();
	await sending.sent();
	await back(page);
	await expect(page.getByRole('dialog')).toHaveCount(0);
	await expect(page).toHaveURL('/more/locations');
	await sending.release();
	await expect(page.getByRole('main').getByRole('link', { name: /Cabin/ })).toBeVisible();
});

test('the message opens the form with the entries, also while the same form is open for another game', async ({ page }) => {
	const key = await account(page);
	const location = await newLocation(key);
	const first = await newGame(key, location, { title: 'Azul' });
	const second = await newGame(key, location, { title: 'Carcassonne' });
	const note = page.getByLabel('Note');
	await openWithin(page, `/games/${first.id}/edit`);
	await note.fill('For the first');
	const sending = await holdSending(page);
	await page.getByRole('button', { name: 'Save', exact: true }).click();
	await sending.sent();
	await page.getByRole('link', { name: 'Cancel' }).click();
	await expect(page).not.toHaveURL(`/games/${first.id}/edit`);
	await page.getByRole('main').evaluate((main, href) => {
		const link = Object.assign(document.createElement('a'), { href });
		main.append(link);
		link.click();
		link.remove();
	}, `/games/${second.id}/edit`);
	await expect(page).toHaveURL(`/games/${second.id}/edit`);
	await sending.release(true);
	await page.getByRole('link', { name: 'Open the form again' }).click();
	await expect(page).toHaveURL(`/games/${first.id}/edit`);
	await expect(page.getByLabel('Title')).toHaveValue('Azul');
	await expect(note).toHaveValue('For the first');
});

test('entries that could not be saved do not come back over newer ones', async ({ page }) => {
	const key = await account(page);
	const game = await newGame(key, await newLocation(key), { title: 'Azul' });
	const path = `/games/${game.id}/edit`;
	const note = page.getByLabel('Note');
	await openWithin(page, path);
	await note.fill('Older');
	const sending = await holdSending(page);
	await page.getByRole('button', { name: 'Save', exact: true }).click();
	await sending.sent();
	await page.getByRole('link', { name: 'Cancel' }).click();
	await expect(page).not.toHaveURL(path);
	// Open again before the answer is there: this form does not have the older entries.
	await page.getByRole('main').evaluate((main, href) => {
		const link = Object.assign(document.createElement('a'), { href });
		main.append(link);
		link.click();
		link.remove();
	}, path);
	await expect(page).toHaveURL(path);
	await sending.release(true);
	await expect(lost(page)).toBeVisible();
	await note.fill('Newer');
	await page.getByRole('button', { name: 'Save', exact: true }).click();
	await expect(page).not.toHaveURL(path);
	await visit(page, path);
	await expect(note).toHaveValue('Newer');
	await expect(page.getByText('Your entries are still here. Save them again.')).toHaveCount(0);
});

/** Holds back each request to the server on its own, in the order in which they were sent. */
async function holdEach(page: Page) {
	const held: ((fail: boolean) => void)[] = [];
	await page.route(/./, async (route) => {
		if (route.request().method() !== 'POST') return route.fallback();
		const fail = await new Promise<boolean>((resolve) => held.push(resolve));
		await (fail ? route.abort() : route.continue()).catch(() => {});
	});
	return {
		sent: (count: number) => expect.poll(() => held.length).toBe(count),
		release: async (index: number, fail = false) => {
			const post = { predicate: (request: { method(): string }) => request.method() === 'POST' };
			const answered = fail ? page.waitForEvent('requestfailed', post) : page.waitForEvent('requestfinished', post);
			held[index](fail);
			await answered;
			await page.waitForTimeout(200);
		}
	};
}

/** To another page within the app, like a link there. */
async function follow(page: Page, path: string) {
	await page.getByRole('main').evaluate((main, href) => {
		const link = Object.assign(document.createElement('a'), { href });
		main.append(link);
		link.click();
		link.remove();
	}, path);
	await expect(page).toHaveURL(path);
}

const save = (page: Page) => page.getByRole('button', { name: 'Save', exact: true });
const cancelLink = (page: Page) => page.getByRole('link', { name: 'Cancel' });
const openAgain = (page: Page) => page.getByRole('link', { name: 'Open the form again' });

/** Two changes of the same game, each left while it is being sent. */
async function sendTwice(page: Page) {
	const key = await account(page);
	const game = await newGame(key, await newLocation(key), { title: 'Azul' });
	const path = `/games/${game.id}/edit`;
	const note = page.getByLabel('Note');
	await openWithin(page, path);
	const sending = await holdEach(page);
	for (const [index, text] of ['Older', 'Newer'].entries()) {
		if (index) await follow(page, path);
		await note.fill(text);
		await save(page).click();
		await sending.sent(index + 1);
		await cancelLink(page).click();
		await expect(page).not.toHaveURL(path);
	}
	return { path, note, sending };
}

test('an older answer does not take away newer entries that could not be saved', async ({ page }) => {
	const { path, note, sending } = await sendTwice(page);
	await sending.release(1, true);
	await sending.release(0);
	await openAgain(page).click();
	await expect(page).toHaveURL(path);
	await expect(note).toHaveValue('Newer');
});

test('entries that failed late do not come back over what was saved after them', async ({ page }) => {
	const { path, note, sending } = await sendTwice(page);
	await sending.release(1);
	await sending.release(0, true);
	await expect(lost(page)).toBeVisible();
	await expect(openAgain(page)).toHaveCount(0);
	await visit(page, path);
	await expect(note).toHaveValue('Newer');
});

test('older entries are not offered while something newer is being sent', async ({ page }) => {
	const { path, note, sending } = await sendTwice(page);
	await sending.release(0, true);
	await expect(lost(page)).toBeVisible();
	await expect(openAgain(page)).toHaveCount(0);
	await follow(page, path);
	await expect(note).toHaveValue('');
	await sending.release(1);
});

test('following the message on the same page asks before it replaces what was typed since', async ({ page }) => {
	const key = await account(page);
	const game = await newGame(key, await newLocation(key), { title: 'Azul' });
	const path = `/games/${game.id}/edit`;
	const note = page.getByLabel('Note');
	await openWithin(page, path);
	const sending = await holdEach(page);
	await note.fill('Sent');
	await save(page).click();
	await sending.sent(1);
	await cancelLink(page).click();
	await expect(page).not.toHaveURL(path);
	await follow(page, path);
	await note.fill('Typed since');
	await sending.release(0, true);
	await openAgain(page).click();
	await question(page).getByRole('button', { name: 'Keep editing' }).click();
	await expect(note).toHaveValue('Typed since');
	await openAgain(page).click();
	await question(page).getByRole('button', { name: 'Discard' }).click();
	await expect(note).toHaveValue('Sent');
	await expect(openAgain(page)).toHaveCount(0);
});

test('the same for a name, whose form asks nothing on the way to another page', async ({ page }) => {
	await account(page);
	const name = page.getByLabel('New location');
	await openWithin(page, '/more/locations');
	const sending = await holdEach(page);
	await name.fill('Attic');
	await page.getByRole('button', { name: 'Add location' }).click();
	await sending.sent(1);
	await follow(page, '/more');
	await follow(page, '/more/locations');
	await name.fill('Cellar');
	await sending.release(0, true);
	await openAgain(page).click();
	await question(page).getByRole('button', { name: 'Discard' }).click();
	await expect(name).toHaveValue('Attic');
	await name.fill('Shed');
	await follow(page, '/more');
});

test('entries that already failed are dropped once something newer is sent', async ({ page }) => {
	const key = await account(page);
	const game = await newGame(key, await newLocation(key), { title: 'Azul' });
	const path = `/games/${game.id}/edit`;
	const note = page.getByLabel('Note');
	await openWithin(page, path);
	const sending = await holdEach(page);
	await note.fill('Older');
	await save(page).click();
	await sending.sent(1);
	await cancelLink(page).click();
	await expect(page).not.toHaveURL(path);
	await follow(page, path);
	await sending.release(0, true);
	await expect(openAgain(page)).toBeVisible();
	await note.fill('Newer');
	await save(page).click();
	await sending.sent(2);
	await expect(lost(page)).toBeVisible();
	await expect(openAgain(page)).toHaveCount(0);
	await cancelLink(page).click();
	await follow(page, path);
	await expect(note).toHaveValue('');
	await sending.release(1);
});

/** Three games nobody has answered for yet. */
async function openGames(page: Page) {
	const key = await account(page);
	const location = await newLocation(key);
	for (const title of ['Aaa', 'Bbb', 'Ccc']) await newGame(key, location, { title });
	await openWithin(page, '/stats');
}
const game = (page: Page, name: string) => page.getByRole('checkbox', { name });
const playedBefore = (page: Page) => page.getByRole('button', { name: 'Played before' });

test('following the message asks about a selection, also from the same page with another query', async ({ page }) => {
	await openGames(page);
	const sending = await holdEach(page);
	await game(page, 'Aaa').check();
	await playedBefore(page).click();
	await sending.sent(1);
	await follow(page, '/more');
	await follow(page, '/stats?list=open');
	const sheet = page.getByRole('dialog');
	await sheet.getByRole('checkbox', { name: 'Bbb' }).check();
	await sending.release(0, true);
	await openAgain(page).click();
	await question(page).getByRole('button', { name: 'Keep editing' }).click();
	await expect(sheet.getByRole('checkbox', { name: 'Bbb' })).toBeChecked();
	await openAgain(page).click();
	await question(page).getByRole('button', { name: 'Discard' }).click();
	await expect(page).toHaveURL('/stats');
	await expect(game(page, 'Aaa')).toBeChecked();
	await expect(game(page, 'Bbb')).not.toBeChecked();
});

test('a selection that was added to while it is being sent is asked about', async ({ page }) => {
	await openGames(page);
	const sending = await holdEach(page);
	await game(page, 'Aaa').check();
	await playedBefore(page).click();
	await sending.sent(1);
	await follow(page, '/more');
	await follow(page, '/stats');
	await sending.release(0, true);
	await game(page, 'Bbb').check();
	await playedBefore(page).click();
	await sending.sent(2);
	await game(page, 'Ccc').check();
	await openAgain(page).click();
	await question(page).getByRole('button', { name: 'Keep editing' }).click();
	await expect(game(page, 'Ccc')).toBeChecked();
	await sending.release(1);
});

test('following the message of a rename asks about a name typed into the field for a new one', async ({ page }) => {
	const key = await account(page);
	await newLocation(key, 'Basement');
	await openWithin(page, '/more/locations');
	const sending = await holdEach(page);
	await page.getByRole('main').getByRole('link', { name: /Basement/ }).click();
	const sheet = page.getByRole('dialog', { name: 'Basement' });
	await sheet.getByLabel('Name').fill('Cabin');
	await sheet.getByRole('button', { name: 'Save' }).click();
	await sending.sent(1);
	await follow(page, '/more/locations');
	const name = page.getByLabel('New location');
	await name.fill('Attic');
	await sending.release(0, true);
	await openAgain(page).click();
	await question(page).getByRole('button', { name: 'Keep editing' }).click();
	await expect(name).toHaveValue('Attic');
	await openAgain(page).click();
	await question(page).getByRole('button', { name: 'Discard' }).click();
	await expect(sheet.getByLabel('Name')).toHaveValue('Cabin');
});

test('following the message stops nothing that is being sent, and keeps the other messages', async ({ page }) => {
	const key = await account(page);
	const location = await newLocation(key);
	const first = await newGame(key, location, { title: 'Azul' });
	const second = await newGame(key, location, { title: 'Carcassonne' });
	const note = page.getByLabel('Note');
	const sending = await holdEach(page);
	await openWithin(page, `/games/${first.id}/edit`);
	for (const [index, game] of [first, second].entries()) {
		if (index) await follow(page, `/games/${game.id}/edit`);
		await note.fill(`For ${game.title}`);
		await save(page).click();
		await sending.sent(index + 1);
		await cancelLink(page).click();
		await expect(page).not.toHaveURL(`/games/${game.id}/edit`);
	}
	await sending.release(0, true);
	await sending.release(1, true);
	await follow(page, '/games/new');
	await page.getByLabel('Title').fill('Cascadia');
	await page.getByRole('button', { name: 'Add game' }).click();
	await sending.sent(3);
	await openAgain(page).click();
	await expect(question(page)).toHaveCount(0);
	await expect(page).toHaveURL(`/games/${second.id}/edit`);
	await expect(note).toHaveValue('For Carcassonne');
	// Entries that came back are entries: leaving them asks.
	await openAgain(page).click();
	await question(page).getByRole('button', { name: 'Discard' }).click();
	await expect(page).toHaveURL(`/games/${first.id}/edit`);
	await expect(note).toHaveValue('For Azul');
	await sending.release(2);
	await expect.poll(async () => (await restOk(key, 'GET', '/games')).games.length).toBe(3);
});

test('another play does not take away the entries of one that could not be saved', async ({ page }) => {
	const key = await account(page);
	const game = await newGame(key, await newLocation(key), { title: 'Azul' });
	const path = `/diary/new?game=${game.id}`;
	const note = page.getByLabel('Note');
	const log = page.getByRole('button', { name: 'Log a play' });
	const sending = await holdEach(page);
	await openWithin(page, path);
	await note.fill('First');
	await log.click();
	await sending.sent(1);
	await page.getByRole('button', { name: 'Cancel' }).click();
	await expect(page).not.toHaveURL(path);
	// Without loading the page as a whole, which would stop what is on its way.
	await follow(page, path);
	await sending.release(0, true);
	await note.fill('Second');
	await log.click();
	await sending.sent(2);
	await sending.release(1);
	await expect(page).not.toHaveURL(path);
	await openAgain(page).click();
	await expect(note).toHaveValue('First');
});

test('whoever is already on the way to another page when the answer comes gets there', async ({ page }) => {
	const key = await account(page);
	const game = await newGame(key, await newLocation(key), { title: 'Azul' });
	const path = `/games/${game.id}/expansions/new`;
	for (const fail of [false, true]) {
		await openWithin(page, path);
		await page.getByLabel('Name', { exact: true }).fill('Entered');
		const sending = await holdSending(page);
		await page.getByRole('button', { name: 'Add expansion' }).click();
		await sending.sent();
		let arrive!: () => void;
		const gate = new Promise<void>((resolve) => (arrive = resolve));
		let asked = false;
		await page.route('**/stats/__data.json*', async (route) => {
			asked = true;
			await gate;
			await route.continue();
		});
		await section(page, 'Stats').click();
		await expect.poll(() => asked).toBe(true);
		// Pointing at the link already loads the page ahead; only a moment later has the way there begun.
		await page.waitForTimeout(200);
		sending.decide(fail);
		await page.waitForTimeout(300);
		await expect(page.getByRole('alert')).toHaveCount(0);
		arrive();
		await expect(page.getByRole('heading', { level: 1, name: 'Stats' })).toBeVisible();
		await expect(lost(page)).toHaveCount(fail ? 1 : 0);
		await page.waitForTimeout(300);
		await expect(page).toHaveURL('/stats');
		await page.unrouteAll({ behavior: 'wait' });
	}
});

test('the same for entries that were rejected, and for an expired sign-in', async ({ page, context }) => {
	const user = freshUser('leave-rejected');
	await signInAs(context, user);
	const key = keyFor(user);
	await newLocation(key);
	const note = page.getByLabel('Note', { exact: true });
	const send = async (text: string) => {
		await visit(page, '/games/new');
		await note.fill(text);
		const sending = await holdSending(page);
		await page.getByRole('button', { name: 'Add game' }).click();
		await sending.sent();
		await section(page, 'Stats').click();
		await expect(page).toHaveURL('/stats');
		return sending;
	};
	await (await send('No title')).release();
	await expect(lost(page)).toContainText('title');
	await page.getByRole('link', { name: 'Open the form again' }).click();
	await expect(note).toHaveValue('No title');
	await note.fill('');

	const sending = await send('Signed out');
	const cookies = await context.cookies();
	await context.clearCookies({ name: 'brb_session' });
	await sending.release();
	await expect(lost(page)).toBeVisible();
	await expect(page).toHaveURL('/stats');
	await context.addCookies(cookies);
	await page.getByRole('link', { name: 'Open the form again' }).click();
	await expect(page).toHaveURL('/games/new');
	await expect(note).toHaveValue('Signed out');
});

test('a form that came back rejected before the page was ready asks before it is left', async ({ page, context }) => {
	const user = freshUser('leave-native');
	await signInAs(context, user);
	await newLocation(keyFor(user));
	await visit(page, '/games/new');
	await page.getByLabel('Note', { exact: true }).fill('Important');
	const answered = page.waitForEvent('load');
	// As without JavaScript: the browser itself sends the form.
	await page.locator('form').filter({ has: page.getByLabel('Title') }).evaluate((form) => HTMLFormElement.prototype.submit.call(form));
	await answered;
	await page.waitForFunction(() => window.earlySubmits === undefined);
	await expect(page.getByLabel('Note', { exact: true })).toHaveValue('Important');
	await section(page, 'Stats').click();
	await expect(question(page)).toBeVisible();
});

test('the message about lost entries comes back after another one', async ({ page }) => {
	const key = await account(page);
	const game = await newGame(key, await newLocation(key), { title: 'Azul' });
	await page.setViewportSize({ width: 320, height: 700 });
	await openWithin(page, `/games/${game.id}/expansions/new`);
	await page.getByLabel('Name', { exact: true }).fill('Entered');
	const sending = await holdSending(page);
	await page.getByRole('button', { name: 'Add expansion' }).click();
	await sending.sent();
	await back(page);
	await expect(page).toHaveURL('/more');
	await sending.release(true);
	await expect(lost(page)).toBeInViewport({ ratio: 1 });
	expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(320);
	await page.getByRole('link', { name: /^Where your games are/ }).click();
	await page.getByLabel('New location').fill('Attic');
	await page.getByRole('button', { name: 'Add location' }).click();
	await expect(page.getByRole('status').filter({ hasText: '“Attic” has been added.' })).toBeVisible();
	await expect(lost(page)).toHaveCount(0);
	await page.getByRole('button', { name: 'Dismiss message' }).click();
	await expect(lost(page)).toBeVisible();
	await page.getByRole('button', { name: 'Dismiss message' }).click();
	await expect(lost(page)).toHaveCount(0);
});

test('a play that was saved without the last change: whoever has left learns about it and can add it', async ({ page }) => {
	const key = await account(page);
	const game = await newGame(key, await newLocation(key), { title: 'Azul' });
	await openWithin(page, `/diary/new?game=${game.id}`);
	const note = page.getByLabel('Note');
	const log = page.getByRole('button', { name: 'Log a play' });
	await note.fill('First');
	// Saved, but the answer gets lost.
	await page.route(/./, async (route) => {
		if (route.request().method() !== 'POST') return route.fallback();
		await route.fetch();
		await route.abort();
	});
	await log.click();
	await expect(page.getByRole('alert')).toContainText('Your entries are still here.');
	await page.unrouteAll({ behavior: 'wait' });
	await note.fill('Second');
	const sending = await holdSending(page);
	await log.click();
	await sending.sent();
	await back(page);
	await expect(page).toHaveURL('/more');
	await sending.release();
	await expect(page.getByText('This play was already saved, but without your last change.')).toBeVisible();
	await page.getByRole('link', { name: 'Open the form again' }).click();
	await expect(note).toHaveValue('Second');
	await page.getByRole('button', { name: 'Save' }).click();
	await expect.poll(async () => (await restOk(key, 'GET', '/plays')).plays.map(({ note }: { note: string }) => note)).toEqual(['Second']);
});

/** A new play of one game, the form opened so that nothing is loaded as a whole afterwards. */
async function newPlay(page: Page) {
	const key = await account(page);
	const game = await newGame(key, await newLocation(key), { title: 'Azul' });
	const path = `/diary/new?game=${game.id}`;
	const sending = await holdEach(page);
	await openWithin(page, path);
	const notes = async () => (await restOk(key, 'GET', '/plays')).plays.map(({ note }: { note: string }) => note).sort();
	return { path, sending, notes, note: page.getByLabel('Note'), log: page.getByRole('button', { name: 'Log a play' }) };
}
const cancelPlay = (page: Page) => page.getByRole('button', { name: 'Cancel' }).click();
/** What is kept in this tab. */
const kept = (page: Page) => page.evaluate(() => JSON.stringify(Object.entries(sessionStorage).filter(([key]) => key.startsWith('draft:'))));

test('two additions from the same address that could not be saved both come back', async ({ page }) => {
	const { path, sending, notes, note, log } = await newPlay(page);
	for (const [index, text] of ['First', 'Second'].entries()) {
		if (index) await follow(page, path);
		await note.fill(text);
		await log.click();
		await sending.sent(index + 1);
		await cancelPlay(page);
		await expect(page).not.toHaveURL(path);
	}
	await sending.release(0, true);
	await expect(lost(page)).toBeVisible();
	await sending.release(1, true);
	await expect.poll(() => kept(page)).toContain('Second');

	await openAgain(page).click();
	await expect(note).toHaveValue('Second');
	// The message about the other one stays.
	await expect(openAgain(page)).toBeVisible();
	await log.click();
	await sending.sent(3);
	await sending.release(2);
	await expect(page).not.toHaveURL(path);

	await openAgain(page).click();
	await expect(note).toHaveValue('First');
	await expect(openAgain(page)).toHaveCount(0);
	await log.click();
	await sending.sent(4);
	await sending.release(3);
	await expect(page).not.toHaveURL(path);
	await expect.poll(notes).toEqual(['First', 'Second']);
});

for (const order of ['after', 'before'] as const) {
	test(`the same addition typed and saved again is not kept for a second time: sent ${order} the first one failed`, async ({ page }) => {
		const { path, sending, notes, note, log } = await newPlay(page);
		await note.fill('Once');
		await log.click();
		await sending.sent(1);
		await cancelPlay(page);
		await expect(page).not.toHaveURL(path);
		// A blank form while the first one is still on its way.
		await follow(page, path);
		await expect(note).toHaveValue('');
		if (order === 'after') {
			await sending.release(0, true);
			await expect(lost(page)).toBeVisible();
		}
		await note.fill('Once');
		await log.click();
		await sending.sent(2);
		if (order === 'before') {
			await sending.release(0, true);
			await expect(lost(page)).toBeVisible();
		}
		await sending.release(1);
		await expect(page).not.toHaveURL(path);
		await expect(openAgain(page)).toHaveCount(0);
		await follow(page, path);
		await expect(note).toHaveValue('');
		await expect.poll(notes).toEqual(['Once']);
	});
}

test('following the message with a rename sheet open brings the new name back right away', async ({ page }) => {
	const key = await account(page);
	await newLocation(key, 'Basement');
	const name = page.getByLabel('New location');
	await openWithin(page, '/more/locations');
	const sending = await holdEach(page);
	await name.fill('Attic');
	await page.getByRole('button', { name: 'Add location' }).click();
	await sending.sent(1);
	await follow(page, '/more');
	await follow(page, '/more/locations');
	await page.getByRole('main').getByRole('link', { name: /Basement/ }).click();
	const sheet = page.getByRole('dialog', { name: 'Basement' });
	await sheet.getByLabel('Name').fill('Cabin');
	await sending.release(0, true);

	await openAgain(page).click();
	await question(page).getByRole('button', { name: 'Keep editing' }).click();
	await expect(question(page)).toHaveCount(0);
	await expect(sheet.getByLabel('Name')).toHaveValue('Cabin');
	await openAgain(page).click();
	await question(page).getByRole('button', { name: 'Discard' }).click();
	await expect(page.getByRole('dialog')).toHaveCount(0);
	await expect(page).toHaveURL('/more/locations');
	await expect(name).toHaveValue('Attic');
	await expect(openAgain(page)).toHaveCount(0);
});

test('a game typed and added again is not kept for a second time, another one still is', async ({ page }) => {
	const key = await account(page);
	await newLocation(key);
	const title = page.getByLabel('Title', { exact: true });
	const add = page.getByRole('button', { name: 'Add game', exact: true });
	const sending = await holdEach(page);
	await openWithin(page, '/games/new');
	for (const [index, text] of ['Azul', 'Carcassonne'].entries()) {
		if (index) await follow(page, '/games/new');
		await title.fill(text);
		await add.click();
		await sending.sent(index + 1);
		await cancelLink(page).click();
		await expect(page).not.toHaveURL('/games/new');
	}
	await follow(page, '/games/new');
	await sending.release(0, true);
	await expect(lost(page)).toBeVisible();
	await sending.release(1, true);
	await expect.poll(() => kept(page)).toContain('Carcassonne');
	await title.fill('Azul');
	await add.click();
	await sending.sent(3);
	await sending.release(2);
	await expect(page).not.toHaveURL('/games/new');
	await expect.poll(() => kept(page)).not.toContain('Azul');
	await openAgain(page).click();
	await expect(title).toHaveValue('Carcassonne');
	await expect(openAgain(page)).toHaveCount(0);
});
