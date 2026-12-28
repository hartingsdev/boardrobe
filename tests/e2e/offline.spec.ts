import type { BrowserContext } from '@playwright/test';
import { expect, test } from '../support/test';
import { keyFor, newGame, newLocation, rest, signInAs, unique } from '../support/api';
import { visit } from '../support/ready';

test.use({ viewport: { width: 390, height: 800 } });

test('opening a page without a connection keeps the app and says why', async ({ page, context }) => {
	const user = unique('offline').replace(' ', '-');
	await signInAs(context, user);
	const key = keyFor(user);
	await newGame(key, await newLocation(key), { title: 'Azul' });
	await visit(page, '/games');
	const message = page.getByText('No connection. Try again later.');
	const tile = page.getByRole('link', { name: /Azul/ });
	const sheet = page.getByRole('dialog', { name: 'Azul' });

	// Once as the device reports it, once as with weak reception: it says online and nothing arrives.
	for (const cut of [
		[() => context.setOffline(true), () => context.setOffline(false)],
		[() => context.route(/./, (route) => route.abort()), () => context.unroute(/./)]
	]) {
		const [off, on] = cut;
		await off();
		await tile.click();
		await expect(message).toBeVisible();
		await expect(page).toHaveURL(/\/games$/);
		await expect(tile).toBeVisible();
		await on();
		await tile.click();
		await expect(sheet).toBeVisible();
		await expect(message).toBeHidden();
		// Closing goes back and fetches the collection; the next round starts once that is done.
		const back = page.waitForResponse((response) => response.url().includes('/games/__data.json'));
		await page.keyboard.press('Escape');
		await (await back).finished();
		await expect(sheet).toBeHidden();
	}
});

test('after staying, unsaved entries are still asked about', async ({ page, context }) => {
	const user = unique('offline').replace(' ', '-');
	await signInAs(context, user);
	const key = keyFor(user);
	const game = await newGame(key, await newLocation(key), { title: 'Azul' });
	await visit(page, `/games/${game.id}/edit`);
	const title = page.getByRole('textbox', { name: 'Title' });
	const question = page.getByRole('dialog', { name: 'Discard your entries?' });
	await title.fill('Azul II');
	await context.setOffline(true);
	for (let round = 0; round < 2; round++) {
		await page.getByRole('link', { name: 'Diary' }).click();
		await expect(question).toBeVisible();
		await question.getByRole('button', { name: 'Discard' }).click();
		await expect(page.getByText('No connection. Try again later.')).toBeVisible();
		await expect(page).toHaveURL(/\/edit$/);
		await expect(title).toHaveValue('Azul II');
	}
	await context.setOffline(false);
	await page.getByRole('link', { name: 'Diary' }).click();
	await question.getByRole('button', { name: 'Discard' }).click();
	await expect(page).toHaveURL(/\/diary$/);
});

test('losing the connection on the way back does not ask the server again and again', async ({ page, context }) => {
	const user = unique('offline').replace(' ', '-');
	await signInAs(context, user);
	const key = keyFor(user);
	await newGame(key, await newLocation(key), { title: 'Azul' });
	await visit(page, '/games');
	await page.getByRole('link', { name: /Azul/ }).click();
	await expect(page.getByRole('dialog', { name: 'Azul' })).toBeVisible();
	let asked = 0;
	await context.route(/./, (route) => {
		asked++;
		return route.abort();
	});
	await page.keyboard.press('Escape');
	await page.waitForTimeout(2000);
	expect(asked).toBeLessThan(6);
});

// Only the data of the next page is lost; the page as a whole and everything that is sent still arrive.
const loseData = (context: BrowserContext) => context.route(/__data\.json/, (route) => route.abort());

async function shelf(context: BrowserContext) {
	const user = unique('offline').replace(' ', '-');
	await signInAs(context, user);
	const key = keyFor(user);
	const location = await newLocation(key);
	return { key, game: await newGame(key, location, { title: 'Azul' }) };
}

test('a saved game is not offered for saving again when the next page cannot be fetched', async ({ page, context }) => {
	const { key } = await shelf(context);
	await visit(page, '/games/new');
	await page.getByRole('textbox', { name: 'Title' }).fill('Patchwork');
	await loseData(context);
	await page.getByRole('button', { name: 'Add game' }).click();
	await expect(page.getByRole('dialog', { name: 'Patchwork' })).toBeVisible();
	expect((await rest(key, 'GET', '/games?text=Patchwork')).body.games).toHaveLength(1);
});

test('a logged play leaves its form when the next page cannot be fetched', async ({ page, context }) => {
	const { game } = await shelf(context);
	await visit(page, `/diary/new?game=${game.id}`);
	await loseData(context);
	await page.getByRole('button', { name: 'Log a play' }).click();
	await expect(page).not.toHaveURL(/\/diary\/new/);
	await expect(page.getByText('No connection. Try again later.')).toBeHidden();
});

test('a closed sheet does not keep its address when the page below cannot be fetched', async ({ page, context }) => {
	const { game } = await shelf(context);
	await visit(page, `/games/${game.id}`);
	await loseData(context);
	await page.keyboard.press('Escape');
	await expect(page).toHaveURL(/\/games$/);
	await expect(page.getByRole('link', { name: /Azul/ })).toBeVisible();
});

test('after staying in a sheet, it closes and opens again', async ({ page, context }) => {
	await shelf(context);
	await visit(page, '/games');
	const tile = page.getByRole('link', { name: /Azul/ });
	const sheet = page.getByRole('dialog', { name: 'Azul' });
	await tile.click();
	await expect(sheet).toBeVisible();
	await context.setOffline(true);
	await sheet.getByRole('link', { name: 'Edit' }).click();
	await expect(page.getByText('No connection. Try again later.')).toBeVisible();
	// Still without a connection: going back may fail, but must not leave a sheet that is gone behind its address.
	await page.keyboard.press('Escape');
	await expect(page).not.toHaveURL(/\/games\/\d+$/);
	await context.setOffline(false);
	await visit(page, '/games');
	await tile.click();
	await expect(sheet).toBeVisible();
});

test('a second press while the first is under way keeps the app too', async ({ page, context }) => {
	await shelf(context);
	await visit(page, '/games');
	// Weak reception: the data is asked for and does not come, until it fails.
	let fail = () => {};
	const failing = new Promise<void>((resolve) => (fail = resolve));
	let asked = 0;
	await context.route(/__data\.json/, async (route) => {
		asked++;
		await failing;
		await route.abort();
	});
	const tile = page.getByRole('link', { name: /Azul/ });
	await tile.click();
	await expect.poll(() => asked).toBeGreaterThan(0);
	await tile.click();
	await context.setOffline(true);
	fail();
	await expect(page.getByText('No connection. Try again later.')).toBeVisible();
	await expect(page).toHaveURL(/\/games$/);
});

/** Holds the requests that match until `fail` or `pass` lets them go. */
async function hold(context: BrowserContext, url: RegExp) {
	let decide = (_abort: boolean) => {};
	const decided = new Promise<boolean>((resolve) => (decide = resolve));
	const held = { asked: 0, fail: () => decide(true), pass: () => decide(false) };
	await context.route(url, async (route) => {
		held.asked++;
		await ((await decided) ? route.abort() : route.continue());
	});
	return held;
}

test('a press elsewhere while a link is under way does not lose the app', async ({ page, context }) => {
	await shelf(context);
	await visit(page, '/games');
	const data = await hold(context, /__data\.json/);
	await page.getByRole('link', { name: /Azul/ }).click();
	await expect.poll(() => data.asked).toBeGreaterThan(0);
	await page.getByRole('heading', { level: 1 }).click();
	await context.setOffline(true);
	data.fail();
	await expect(page.getByText('No connection. Try again later.')).toBeVisible();
	await expect(page).toHaveURL(/\/games$/);
});

test('leaving while a change is being saved does not leave the form stuck', async ({ page, context }) => {
	const { game } = await shelf(context);
	await visit(page, `/games/${game.id}/edit`);
	await page.getByRole('textbox', { name: 'Title' }).fill('Azul II');
	const sent = await hold(context, /\/edit$/);
	await page.getByRole('button', { name: 'Save' }).click();
	await expect.poll(() => sent.asked).toBe(1);
	const data = await hold(context, /__data\.json/);
	await page.getByRole('link', { name: 'Cancel' }).click();
	await expect.poll(() => data.asked).toBeGreaterThan(0);
	const saved = page.waitForResponse((response) => response.request().method() === 'POST');
	sent.pass();
	await (await saved).finished();
	// The change is in; only now does it show that the data of the game does not come.
	data.fail();
	await expect(page).not.toHaveURL(/\/edit$/);
});
