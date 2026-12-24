import { expect, test, type Page } from '../support/test';
import { freshUser, keyFor, newGame, newLocation, restOk, signInAs } from '../support/api';
import { visit } from '../support/ready';

// Motion is decoration: whatever it does, the app has to work the same way with it, without it and in the middle of it.

async function shelf(page: Page) {
	const user = freshUser('motion');
	const key = keyFor(user);
	const home = await newLocation(key, 'Home');
	const azul = await newGame(key, home, { title: 'Azul', maxMinutes: 45 });
	const catan = await newGame(key, home, { title: 'Catan', maxMinutes: 90 });
	await signInAs(page.context(), user);
	return { key, azul, catan };
}

/** Counts the transitions and remembers which pictures took part in them. */
const watch = (page: Page) =>
	page.addInitScript(() => {
		const seen: string[] = [];
		Object.assign(window, { seen });
		const original = Document.prototype.startViewTransition;
		Document.prototype.startViewTransition = function (...args) {
			const transition = original.apply(this, args as Parameters<typeof original>);
			void transition.ready.then(
				() => {
					const names = document
						.getAnimations()
						.map((animation) => (animation.effect as KeyframeEffect).pseudoElement ?? '');
					seen.push(names.some((name) => name.includes('group(picture)')) ? 'picture' : 'page');
				},
				() => seen.push('skipped')
			);
			return transition;
		};
	});
const seen = (page: Page) => page.evaluate(() => (window as unknown as { seen: string[] }).seen);
const game = (page: Page, title: string) => page.getByRole('dialog', { name: title });
/** Names left over would stop the next transition. */
const leftovers = (page: Page) => page.locator('[style*="view-transition-name"]');

test('a poster grows into its game and back, by arrow, Escape and history', async ({ page }) => {
	const { azul } = await shelf(page);
	await watch(page);
	await page.goto('/games');
	const tile = page.getByRole('link', { name: /Azul/ });
	const ways = [
		() => game(page, 'Azul').getByRole('link', { name: 'Back', exact: true }).click(),
		() => page.keyboard.press('Escape'),
		() => page.goBack()
	];
	for (const [index, close] of ways.entries()) {
		await tile.click();
		await expect(page).toHaveURL(`/games/${azul.id}`);
		await expect(game(page, 'Azul')).toBeVisible();
		await expect.poll(() => seen(page)).toHaveLength(2 * index + 1);
		await expect(leftovers(page)).toHaveCount(0);
		await close();
		await expect(page.getByRole('dialog')).toHaveCount(0);
		await expect(page).toHaveURL('/games');
		await expect.poll(() => seen(page)).toHaveLength(2 * index + 2);
		await expect(leftovers(page)).toHaveCount(0);
		await expect(tile).toBeFocused();
	}
	expect(new Set(await seen(page))).toEqual(new Set(['picture']));
});

test('a tap in the middle of the motion counts', async ({ page }) => {
	const { catan } = await shelf(page);
	for (let round = 0; round < 3; round += 1) {
		await page.goto('/games');
		// Before the page is ready, the link loads the game as a page of its own, without any motion.
		await page.waitForFunction(() => window.earlySubmits === undefined);
		await page.getByRole('link', { name: /Azul/ }).click();
		// The game is there, but its poster is still growing.
		await page.waitForFunction(() => document.querySelector('dialog[open] .poster') !== null);
		await page.keyboard.press('Escape');
		await page.keyboard.press('Escape');
		await expect(page.getByRole('dialog')).toHaveCount(0);
		await expect(page).toHaveURL('/games');
		await page.getByRole('link', { name: /Catan/ }).click();
		await expect(page).toHaveURL(`/games/${catan.id}`);
		await game(page, 'Catan').getByRole('link', { name: 'Log a play' }).click();
		await expect(page).toHaveURL(/\/diary\/new\?game=/);
	}
});

test('whoever wants less motion gets none', async ({ page }) => {
	const { key, azul } = await shelf(page);
	await restOk(key, 'POST', '/plays', { gameId: azul.id, newPlayers: ['Anna'] }, 201);
	await page.emulateMedia({ reducedMotion: 'reduce' });
	await watch(page);
	await visit(page, '/games');
	await page.getByRole('link', { name: /Azul/ }).click();
	await expect(game(page, 'Azul')).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(page.getByRole('dialog')).toHaveCount(0);
	expect(await seen(page)).toEqual([]);
	await page.goto('/stats');
	await expect(page.getByRole('heading', { name: 'Most played' })).toBeVisible();
	expect(await page.evaluate(() => document.getAnimations().filter(({ playState }) => playState === 'running').length)).toBe(0);
});

test('without support in the browser the pages simply change', async ({ page }) => {
	const { azul } = await shelf(page);
	await page.addInitScript(() => void delete (Document.prototype as Partial<Document>).startViewTransition);
	await visit(page, '/games');
	await page.getByRole('link', { name: /Azul/ }).click();
	await expect(page).toHaveURL(`/games/${azul.id}`);
	await expect(game(page, 'Azul')).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(page.getByRole('dialog')).toHaveCount(0);
	await expect(page).toHaveURL('/games');
});

test('the red mark is behind the icon of the current section at every width of a phone', async ({ page }) => {
	await shelf(page);
	await page.emulateMedia({ reducedMotion: 'reduce' });
	for (const width of [320, 390, 719]) {
		await page.setViewportSize({ width, height: 800 });
		for (const path of ['/games', '/diary', '/stats', '/more']) {
			await page.goto(path);
			const nav = page.getByRole('navigation', { name: 'Sections' });
			const icon = (await nav.locator('[aria-current=page] svg').boundingBox())!;
			const mark = await nav.locator('.mark').evaluate((element) => {
				const { x, y, width } = element.getBoundingClientRect();
				return { middle: x + width / 2, y };
			});
			expect(Math.abs(mark.middle - (icon.x + icon.width / 2)), `${path} at ${width}`).toBeLessThan(1.5);
			expect(Math.abs(mark.y - icon.y), `${path} at ${width}`).toBeLessThan(2);
		}
	}
});

test('a logged play is announced with a meeple, other messages are not', async ({ page }) => {
	const { azul } = await shelf(page);
	await page.goto(`/diary/new?game=${azul.id}`);
	await page.getByRole('dialog').getByRole('button', { name: 'Log a play' }).click();
	const toast = page.locator('.toast').filter({ hasText: 'Play logged' });
	await expect(toast.locator('svg.hop')).toBeVisible();
	await page.goto('/more/players');
	await page.getByLabel('New player').fill('Ben');
	await page.getByRole('button', { name: 'Add player' }).click();
	const plain = page.locator('.toast').filter({ hasText: 'Ben' });
	await expect(plain).toBeVisible();
	await expect(plain.locator('svg.hop')).toHaveCount(0);
});
