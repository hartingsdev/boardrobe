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
