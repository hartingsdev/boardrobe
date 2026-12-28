import { expect, test, type Locator, type Page } from '../support/test';
import { browserNames } from '../support/accessible-names';
import { keyFor, newGame, newLocation, restOk, signInAs, unique } from '../support/api';
import { visit } from '../support/ready';

// What a screen reader gets to say, and whether a message can be seen where somebody is looking.

const phone = { width: 390, height: 800 };
test.use({ viewport: phone });

async function account(page: Page) {
	const user = unique('messages').replace(' ', '-');
	await signInAs(page.context(), user);
	return keyFor(user);
}

const dialog = (page: Page, name?: string) => page.getByRole('dialog', { name });
const offline = (page: Page) =>
	page.route(/./, (route) => (route.request().method() === 'POST' ? route.abort() : route.continue()));
/** Inside the window, and nothing lies over it. */
async function expectSeen(message: Locator, where: string) {
	await expect(message, where).toBeInViewport({ ratio: 1 });
	const covered = () =>
		message.evaluate((element) => {
			const { left, top, width, height } = element.getBoundingClientRect();
			const hit = document.elementFromPoint(left + Math.min(20, width / 2), top + height / 2);
			return !(hit && (element.contains(hit) || hit.contains(element)));
		});
	await expect.poll(covered, where).toBe(false);
}

test('the browser gives titles to screen readers with the spaces between their words', async ({ page }) => {
	const key = await account(page);
	const home = await newLocation(key);
	const titles = ['Die Siedler von Catan', 'Ticket to Ride', 'Mensch-ärgere-dich nicht', 'Das verrückte Labyrinth'];
	for (const [n, title] of titles.entries()) {
		const game = await newGame(key, home, { title, rulesUrl: 'https://example.org/rules' });
		await restOk(key, 'POST', '/plays', { gameId: game.id, playedOn: `2026-12-0${n + 1}` }, 201);
		await visit(page, `/games/${game.id}/edit`);
		expect((await browserNames(page, 'DisclosureTriangle')).filter((name) => name.includes('filled in'))).toEqual([
			'Description, edition and links 1 filled in'
		]);
	}
	for (const path of ['/games', '/diary', '/stats']) {
		await visit(page, path);
		for (const width of [320, 390, 1280]) {
			await page.setViewportSize({ width, height: 800 });
			const names = (await browserNames(page, 'link')).join('\n');
			for (const title of titles) expect(names, `${path} at ${width} px`).toContain(title);
		}
	}
});

test('without a connection the message is where the button is', async ({ page }) => {
	const key = await account(page);
	const game = await newGame(key, await newLocation(key), { title: 'Azul' });
	for (const width of [390, 1280]) {
		await page.setViewportSize({ width, height: 800 });
		for (const [path, field, button] of [
			[`/games/${game.id}/edit`, 'Title', 'Save'],
			[`/games/${game.id}/expansions/new`, 'Name', 'Add expansion'],
			[`/diary/new?game=${game.id}`, 'Note', 'Log a play'],
			['/more/locations', 'New location', 'Add location']
		]) {
			await visit(page, path);
			await offline(page);
			const input = page.getByLabel(field, { exact: field !== 'Note' });
			await input.fill('Something else');
			await page.getByRole('button', { name: button, exact: true }).click();
			const alert = page.getByRole('alert').filter({ hasText: 'That didn’t work.' });
			await expectSeen(alert, `${path} at ${width} px`);
			// No field is to blame.
			await expect(page.locator('[aria-invalid=true]')).toHaveCount(0);
			if (field !== 'Note') {
				// Enter sends the form from its first field, where the button may be out of sight.
				await input.press('Enter');
				await expectSeen(alert, `${path} at ${width} px, by Enter`);
			}
			await page.unrouteAll();
		}
	}
});

test('an instruction and an error stay until they are done with', async ({ page }) => {
	await page.clock.install();
	const key = await account(page);
	const game = await newGame(key, await newLocation(key), { title: 'Azul', minPlayers: 2, estimated: ['minPlayers'] });
	await visit(page, '/stats');
	const open = page.getByRole('region', { name: 'No play logged yet' });
	await open.getByRole('button', { name: 'Played before' }).click();
	const first = open.getByRole('alert').filter({ hasText: 'Select some games first.' });
	await expectSeen(first, 'stats');
	await page.clock.runFor(60_000);
	await expect(first).toBeVisible();
	await open.getByRole('checkbox', { name: 'Azul' }).check();
	await expect(first).toHaveCount(0);

	await visit(page, `/games/${game.id}`);
	await offline(page);
	await dialog(page, 'Azul').getByRole('button', { name: /Looks right/ }).click();
	const failed = page.getByRole('status').filter({ hasText: 'That didn’t work. Try again.' });
	await expect(failed).toBeVisible();
	await page.clock.runFor(60_000);
	await expect(failed).toBeVisible();
	await page.getByRole('button', { name: 'Dismiss message' }).click();
	await expect(failed).toHaveCount(0);
});

test('merging asks first and names both categories', async ({ page }) => {
	const key = await account(page);
	const game = await newGame(key, await newLocation(key), { title: 'Azul', categories: ['Koop', 'Co-op', 'Family'] });
	const categories = async () => (await restOk(key, 'GET', `/games/${game.id}`)).categories;
	await visit(page, '/more/categories');
	await page.getByRole('main').getByRole('link', { name: /^Koop/ }).click();
	const sheet = dialog(page, 'Koop');
	const merge = sheet.getByRole('button', { name: 'Merge', exact: true });
	await sheet.getByLabel('Merge into').selectOption('Co-op');
	await merge.click();
	const question = sheet.getByRole('group', { name: 'Merge “Koop” into “Co-op”? This can’t be undone.' });
	await expect(question.getByRole('button', { name: 'Cancel' })).toBeFocused();
	await question.getByRole('button', { name: 'Cancel' }).click();
	await expect(merge).toBeFocused();
	expect(await categories()).toContain('Koop');
	// Another choice is another question.
	await merge.click();
	await sheet.getByLabel('Merge into').selectOption('Family');
	await expect(sheet.getByRole('group', { name: /^Merge/ })).toHaveCount(0);
	await merge.click();
	await sheet.getByRole('group', { name: 'Merge “Koop” into “Family”? This can’t be undone.' }).getByRole('button', { name: 'Yes, merge' }).click();
	await expect(page.getByRole('status').filter({ hasText: '“Koop” has been merged into “Family”.' })).toBeVisible();
	expect((await categories()).sort()).toEqual(['Co-op', 'Family']);
});

test('every sheet of a category starts without a choice and without a question', async ({ page }) => {
	const key = await account(page);
	await newGame(key, await newLocation(key), { title: 'Azul', categories: ['Aaa', 'Bbb', 'Ccc'] });
	await visit(page, '/more/categories');
	const open = (name: string) => page.getByRole('main').getByRole('link', { name: new RegExp(`^${name}`) }).click();
	await open('Aaa');
	await dialog(page, 'Aaa').getByLabel('Merge into').selectOption('Bbb');
	await dialog(page, 'Aaa').getByRole('button', { name: 'Merge', exact: true }).click();
	await expect(dialog(page, 'Aaa').getByRole('group', { name: /^Merge/ })).toBeVisible();
	await dialog(page, 'Aaa').getByRole('button', { name: 'Close' }).click();
	for (const name of ['Ccc', 'Aaa']) {
		await expect(page.getByRole('dialog')).toHaveCount(0);
		await open(name);
		await expect(dialog(page, name).getByLabel('Merge into')).toHaveValue('');
		await expect(dialog(page, name).getByRole('group', { name: /^Merge/ })).toHaveCount(0);
		await expect(dialog(page, name).getByRole('button', { name: 'Merge', exact: true })).toBeDisabled();
		await dialog(page, name).getByRole('button', { name: 'Close' }).click();
	}
});

test('an error message goes along with its page, but not when only a sheet opens or closes', async ({ page }) => {
	const key = await account(page);
	const game = await newGame(key, await newLocation(key), { title: 'Azul', minPlayers: 2, estimated: ['minPlayers'] });
	await visit(page, '/games');
	await page.getByRole('main').getByRole('link', { name: /Azul/ }).click();
	await offline(page);
	await dialog(page, 'Azul').getByRole('button', { name: /Looks right/ }).click();
	const failed = page.getByRole('status').filter({ hasText: 'That didn’t work. Try again.' });
	await expect(failed).toBeVisible();
	await page.goBack();
	await expect(page).toHaveURL('/games');
	await expect(failed).toHaveCount(0);

	// Copying is not allowed here, so that it fails.
	await restOk(key, 'POST', '/plays', { gameId: game.id }, 201);
	await visit(page, '/stats');
	await page.evaluate(() => Object.defineProperty(navigator, 'clipboard', { value: undefined, configurable: true }));
	await page.getByRole('navigation', { name: 'Sections' }).getByRole('link', { name: 'My stuff' }).click();
	await page.getByRole('link', { name: /Connect agent/ }).click();
	await page.getByRole('button', { name: /^Copy/ }).first().click();
	const uncopied = page.getByRole('status').filter({ hasText: 'Copying didn’t work.' });
	await expect(uncopied).toBeVisible();
	await page.getByRole('navigation', { name: 'Sections' }).getByRole('link', { name: 'Diary' }).click();
	await expect(page).toHaveURL('/diary');
	await expect(uncopied).toHaveCount(0);
});

test.describe('names in “Who played?”', () => {
	const who = (page: Page) => dialog(page).getByRole('combobox', { name: 'Who played?' });
	const chip = (page: Page, name: string) => dialog(page).getByRole('button', { name: `Remove ${name}`, exact: true });
	const spoken = (page: Page, text: string) => dialog(page).locator('[aria-live=polite]').filter({ hasText: text });

	async function open(page: Page) {
		const key = await account(page);
		const game = await newGame(key, await newLocation(key), { title: 'Azul' });
		await restOk(key, 'POST', '/players', { name: 'Anna' }, 201);
		await visit(page, `/diary/new?game=${game.id}`);
		return key;
	}

	test('a name left with Tab is at the table and can win', async ({ page }) => {
		const key = await open(page);
		await who(page).pressSequentially('Jonas');
		await page.keyboard.press('Tab');
		await expect(chip(page, 'Jonas, guest')).toBeVisible();
		await expect(who(page)).toHaveValue('');
		// The question for the winner has appeared, and Tab does not pass it.
		const won = dialog(page).getByRole('group', { name: /Who won\?/ }).getByRole('button', { name: 'Jonas' });
		await expect(won).toBeFocused();
		await page.keyboard.press('Enter');
		await dialog(page).getByRole('button', { name: 'Log a play' }).click();
		await expect(page.getByRole('status').filter({ hasText: 'Play logged' })).toBeVisible();
		expect((await restOk(key, 'GET', '/plays')).plays).toMatchObject([{ guests: [{ name: 'Jonas' }], winners: ['Jonas'] }]);
	});

	test('Tab takes a suggestion only if somebody has moved to it', async ({ page }) => {
		await open(page);
		await who(page).pressSequentially('Ann');
		await expect(dialog(page).getByRole('option', { name: 'Anna', exact: true })).toHaveAttribute('aria-selected', 'true');
		await page.keyboard.press('Tab');
		await expect(chip(page, 'Ann, guest')).toBeVisible();
		await chip(page, 'Ann, guest').click();

		await who(page).pressSequentially('Ann');
		await page.keyboard.press('ArrowDown');
		await page.keyboard.press('ArrowUp');
		await page.keyboard.press('Tab');
		await expect(chip(page, 'Anna')).toBeVisible();
		await expect(who(page)).toHaveValue('');
		await expect(who(page)).not.toBeFocused();
		await chip(page, 'Anna').click();

		// Adding to the people is a suggestion like the others.
		await who(page).pressSequentially('Eva');
		await page.keyboard.press('ArrowDown');
		await page.keyboard.press('Tab');
		await expect(chip(page, 'Eva, new')).toBeVisible();

		// Whoever goes on typing has not moved to what is highlighted then.
		await who(page).pressSequentially('An');
		await page.keyboard.press('ArrowDown');
		await who(page).pressSequentially('n');
		await page.keyboard.press('Tab');
		await expect(chip(page, 'Ann, guest')).toBeVisible();
	});

	test('the same after a tap elsewhere, and a tap on the button still counts', async ({ page }) => {
		const key = await open(page);
		await who(page).pressSequentially('Jonas');
		await dialog(page).getByLabel('Note').click();
		await expect(chip(page, 'Jonas, guest')).toBeVisible();
		await who(page).pressSequentially('Eva');
		await dialog(page).getByRole('button', { name: 'Log a play' }).click();
		await expect(page.getByRole('status').filter({ hasText: 'Play logged' })).toBeVisible();
		expect((await restOk(key, 'GET', '/plays')).plays).toMatchObject([{ guests: [{ name: 'Jonas' }, { name: 'Eva' }] }]);
	});

	test('in the form for a game, a tap on the button counts although the new entry moves it', async ({ page }) => {
		const key = await account(page);
		const game = await newGame(key, await newLocation(key), { title: 'Azul' });
		await visit(page, `/games/${game.id}/edit`);
		const tags = page.getByRole('combobox', { name: 'Tags' });
		await tags.pressSequentially('Drafting');
		await page.getByRole('button', { name: 'Save' }).click();
		await expect(page).toHaveURL(`/games/${game.id}`);
		expect((await restOk(key, 'GET', `/games/${game.id}`)).tags).toEqual(['Drafting']);
	});

	test('the announcement says how somebody was added', async ({ page }) => {
		await open(page);
		await who(page).fill('Jonas');
		await dialog(page).getByRole('option', { name: 'Add “Jonas” as a guest' }).click();
		await expect(spoken(page, 'Jonas added as a guest.')).toHaveCount(1);
		await who(page).fill('Eva');
		await dialog(page).getByRole('option', { name: 'Add “Eva” to People' }).click();
		await expect(spoken(page, 'Eva will be added to People.')).toHaveCount(1);
		await who(page).fill('Anna');
		await who(page).press('Enter');
		await expect(spoken(page, 'Anna added.')).toHaveCount(1);
	});
});

test('a message at a field goes as soon as the field is corrected, and no sooner', async ({ page }) => {
	const key = await account(page);
	const home = await newLocation(key, 'Home');
	await newLocation(key, 'Basement');
	const game = await newGame(key, home, { title: 'Azul' });
	const invalid = page.locator('[aria-invalid=true]');

	await visit(page, '/diary/new');
	const sheet = dialog(page, 'Log a play');
	await sheet.getByRole('button', { name: 'Log a play' }).click();
	const message = sheet.getByText('Choose a game.', { exact: true });
	await expect(message).toBeVisible();
	await sheet.getByLabel('Note').fill('Fun');
	await expect(message).toBeVisible();
	await sheet.getByLabel('Game', { exact: true }).selectOption(String(game.id));
	await expect(message).toHaveCount(0);
	await expect(invalid).toHaveCount(0);

	await visit(page, `/games/${game.id}/edit`);
	await page.getByLabel('Title').fill('');
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(invalid).toHaveCount(1);
	await page.getByLabel('Title').pressSequentially('A');
	await expect(invalid).toHaveCount(0);
	// The same for buttons that belong to a message.
	await page.getByRole('button', { name: 'Home' }).click();
	await page.getByRole('button', { name: 'Save' }).click();
	const places = page.getByRole('group', { name: 'Locations' });
	await expect(places).toBeFocused();
	const missing = await places.locator('p').textContent();
	expect(missing).toBeTruthy();
	await places.getByRole('button', { name: 'Basement' }).click();
	await expect(places.locator('p')).toHaveCount(0);

	await visit(page, '/more/locations');
	await page.getByRole('button', { name: 'Add location' }).click();
	await expect(page.getByText('Enter a name.')).toBeVisible();
	await page.getByLabel('New location').fill('Attic');
	await expect(page.getByText('Enter a name.')).toHaveCount(0);
});

test('one attempt reports every mistake, and correcting one field takes away only its message', async ({ page }) => {
	const key = await account(page);
	const game = await newGame(key, await newLocation(key), { title: 'Azul' });
	await visit(page, `/games/${game.id}/edit`);
	await page.getByRole('textbox', { name: 'Title' }).fill('');
	await page.getByRole('textbox', { name: 'Minimum players' }).fill('4');
	await page.getByRole('textbox', { name: 'Maximum players' }).fill('2');
	await page.getByRole('textbox', { name: 'Maximum minutes' }).fill('abc');
	await page.getByRole('button', { name: 'Save' }).click();
	const invalid = page.locator('form [aria-invalid=true]');
	await expect(invalid).toHaveCount(3);
	await expect(page.getByRole('textbox', { name: 'Title' })).toBeFocused();
	await page.getByRole('textbox', { name: 'Title' }).fill('Azul');
	await expect(invalid).toHaveCount(2);
});

test('the place that announces the complexity is there before it has something to say', async ({ page }) => {
	const key = await account(page);
	const game = await newGame(key, await newLocation(key), { title: 'Azul' });
	await visit(page, `/games/${game.id}/edit`);
	await page.locator('[aria-live=polite]').evaluateAll((regions) => regions.forEach((region) => region.setAttribute('data-early', '')));
	const weight = page.getByLabel('Number from 1 to 5 (optional)');
	await weight.fill('2.5');
	const region = page.locator('[aria-live=polite]').filter({ hasText: /medium/i });
	await expect(region).toBeVisible();
	await expect(region).toHaveAttribute('data-early', '');
	await weight.fill('');
	await expect(region).toHaveCount(0);
	await expect(page.getByRole('group', { name: 'Complexity' })).toBeVisible();
});

test('in high contrast the icon of the current section can be seen', async ({ page }) => {
	await account(page);
	for (const colorScheme of ['light', 'dark'] as const) {
		await page.emulateMedia({ forcedColors: 'active', colorScheme });
		await visit(page, '/games');
		const link = page.getByRole('navigation', { name: 'Sections' }).locator('[aria-current=page]');
		const [icon, behind] = await link.evaluate((element) => {
			const probe = document.body.appendChild(document.createElement('i'));
			probe.style.cssText = 'forced-color-adjust: none; color: Canvas';
			const canvas = getComputedStyle(probe).color;
			probe.remove();
			return [getComputedStyle(element.querySelector('path')!).stroke, canvas];
		});
		expect(icon, colorScheme).not.toBe(behind);
	}
});
