import { expect, test } from '../support/test';
import { keyFor, newGame, newLocation, signInAs, unique } from '../support/api';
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
