import { createHash } from 'node:crypto';
import { existsSync, readdirSync } from 'node:fs';
import { expect, test, type Locator, type Page, type Route } from '../support/test';
import sharp from 'sharp';
import { app, connect, keyFor, newGame, newLocation, provider, rest, restOk, signInAs, unique, withDb } from '../support/api';
import { CAMERA, heic, inspect, photo, picture, pngHeader, renamedText, svg } from '../support/pictures';

// Own pictures: uploading in the form, collection and game page, replacing, removing, other accounts and
// limits. All pictures are made in the test.

const FORMAT = 'This format doesn’t work. Use a JPEG, PNG or WebP.';
const TOO_BIG = 'The picture is too large. The limit is 10 MB.';
const HEAVY = 'This picture needs too much memory to process. Save it smaller (25 megapixels at most) and choose it again.';
const SAVED = 'The details are saved, the picture isn’t: ';
const imagesDir = '.e2e-data/data/images';

async function account(page: Page) {
	const user = unique('images').replace(' ', '-');
	await signInAs(page.context(), user);
	return { key: keyFor(user), user };
}

const file = (name: string, mimeType: string, buffer: Buffer) => ({ name, mimeType, buffer });
const imageIdOf = (game: number) =>
	withDb((db) => (db.prepare('SELECT image_id AS id FROM games WHERE id = ?').get(game) as { id: string | null }).id);
const accountOf = (game: number) =>
	withDb((db) => (db.prepare('SELECT account_id AS id FROM games WHERE id = ?').get(game) as { id: number }).id);
const filesOf = (account: number) => (existsSync(`${imagesDir}/${account}`) ? readdirSync(`${imagesDir}/${account}`).sort() : []);
const toast = (page: Page, text: string) => page.getByRole('status').filter({ hasText: text });
const detail = (page: Page) => page.getByRole('dialog').locator('article');
const chooser = (page: Page) => page.getByLabel('Your own picture (optional)');
/** Opens the form and in it the group with the picture. */
async function openForm(page: Page, url: string) {
	await page.goto(url);
	await page.getByText('Picture and poster').click();
}
const loaded = (image: Locator) => expect.poll(() => image.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true);

/** Creates a game and uploads a picture for it, without the form; returns the game and the id of the picture. */
async function gameWithPicture(page: Page, key: string, title = 'Azul', bytes?: Buffer) {
	const game = await newGame(key, await newLocation(key, unique('Home')), { title });
	const reply = await page.request.post(`/games/${game.id}/image`, {
		data: bytes ?? (await photo(1600, 1000, 6)),
		headers: { 'content-type': 'application/octet-stream', accept: 'application/json' }
	});
	expect(reply.status()).toBe(200);
	return { game, imageId: ((await reply.json()) as { imageId: string }).imageId };
}

test('a new game with a picture: preview in the form, then the picture in the collection and on the game page instead of the poster', async ({ page }) => {
	const { key } = await account(page);
	await newLocation(key, 'Home');
	await openForm(page, '/games/new');
	await page.getByLabel('Title').fill('Azul');
	await chooser(page).setInputFiles(file('photo.jpg', 'image/jpeg', await photo(1600, 1000)));
	await expect(page.getByRole('img', { name: 'Preview of the chosen file' })).toBeVisible();
	// The picture does not go with the form: the form's request stays small.
	const sizes: Record<string, number> = {};
	await page.route(/\/games\/(new|\d+\/image)$/, async (route) => {
		const request = route.request();
		if (request.method() === 'POST') sizes[new URL(request.url()).pathname.endsWith('/new') ? 'form' : 'image'] = request.postDataBuffer()?.length ?? 0;
		await route.continue();
	});
	await page.getByRole('button', { name: 'Add game' }).click();

	await expect(page).toHaveURL(/\/games\/\d+$/);
	await expect(toast(page, '“Azul” is now on the shelf.')).toBeVisible();
	expect(sizes.form).toBeLessThan(2000);
	expect(sizes.image).toBeGreaterThan(10_000);

	const id = Number(new URL(page.url()).pathname.split('/').pop());
	const box = page.locator(`#game-${id}`);
	await expect(box.locator('img')).toHaveAttribute('src', new RegExp(`^/games/${id}/image\\?v=[0-9a-f]{32}&size=small$`));
	await expect(box.locator('svg')).toHaveCount(0);
	await loaded(box.locator('img'));
	await expect(detail(page).getByRole('img', { name: 'Your picture of “Azul”' })).toHaveAttribute('src', /size=large$/);
	await expect(detail(page).locator('svg')).toHaveCount(0);
	await loaded(detail(page).getByRole('img'));
	expect(imageIdOf(id)).toMatch(/^[0-9a-f]{32}$/);
});

test('without a picture the drawn poster stays', async ({ page }) => {
	const { key } = await account(page);
	const game = await newGame(key, await newLocation(key), { title: 'Azul', categories: ['Tile-laying'] });
	await page.goto(`/games/${game.id}`);
	await expect(page.locator(`#game-${game.id} svg`)).toHaveCount(1);
	await expect(page.locator(`#game-${game.id} img`)).toHaveCount(0);
	await expect(detail(page).locator('svg')).toHaveCount(1);
});

test('the picture arrives rotated, without place and camera and with headers that let only the own browser keep it', async ({ page }) => {
	const { key } = await account(page);
	const { game, imageId } = await gameWithPicture(page, key, 'Azul', await photo(1600, 1000, 6));
	const url = `/games/${game.id}/image?v=${imageId}`;
	for (const [size, width] of [['large', 1000], ['small', 160]] as const) {
		const reply = await page.request.get(`${url}&size=${size}`);
		expect(reply.status()).toBe(200);
		expect(reply.headers()['content-type']).toBe('image/webp');
		expect(reply.headers()['x-content-type-options']).toBe('nosniff');
		expect(reply.headers()['cache-control']).toBe('private, max-age=31536000, immutable');
		const bytes = await reply.body();
		expect(bytes.includes(CAMERA)).toBe(false);
		// 1600 × 1000 rotated by 90°: shown as 1000 × 1600; the picture is not enlarged.
		const meta = await inspect(bytes);
		expect(meta).toMatchObject({ format: 'webp', hasExif: false, hasXmp: false, hasIcc: false });
		expect(meta.height! > meta.width!).toBe(true);
		expect(meta.width).toBe(width);
	}
	// The pages themselves stay out of any cache.
	const gamePage = await page.request.get(`/games/${game.id}`);
	expect(gamePage.headers()['cache-control']).toBe('private, no-store');
});

test('replacing a picture: a new address, the old one no longer exists, the old files are deleted', async ({ page }) => {
	const { key } = await account(page);
	const { game, imageId } = await gameWithPicture(page, key);
	const owner = accountOf(game.id);
	expect(filesOf(owner)).toEqual([`${imageId}-large.webp`, `${imageId}-small.webp`]);

	await openForm(page, `/games/${game.id}/edit`);
	await expect(page.getByRole('img', { name: 'Currently saved' })).toBeVisible();
	await chooser(page).setInputFiles(file('new.png', 'image/png', await picture('png', 900, 700)));
	await expect(page.getByRole('img', { name: 'Preview of the chosen file' })).toBeVisible();
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(toast(page, 'Saved.')).toBeVisible();

	const next = imageIdOf(game.id)!;
	expect(next).not.toBe(imageId);
	expect(filesOf(owner)).toEqual([`${next}-large.webp`, `${next}-small.webp`]);
	expect((await page.request.get(`/games/${game.id}/image?v=${imageId}`)).status()).toBe(404);
	expect((await page.request.get(`/games/${game.id}/image?v=${next}`)).status()).toBe(200);
	await expect(page.locator(`#game-${game.id} img`)).toHaveAttribute('src', new RegExp(next));
});

test('removing a picture brings back the poster and deletes the files', async ({ page }) => {
	const { key } = await account(page);
	const { game, imageId } = await gameWithPicture(page, key);
	const owner = accountOf(game.id);
	await openForm(page, `/games/${game.id}/edit`);
	await page.getByRole('button', { name: 'Remove picture' }).click();
	await expect(page.getByText('The picture will be removed when you save.')).toBeVisible();
	// You can still change your mind; then the picture stays.
	await page.getByRole('button', { name: 'Keep picture' }).click();
	await expect(page.getByRole('img', { name: 'Currently saved' })).toBeVisible();
	await page.getByRole('button', { name: 'Remove picture' }).click();
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(toast(page, 'Saved.')).toBeVisible();

	expect(imageIdOf(game.id)).toBeNull();
	expect(filesOf(owner)).toEqual([]);
	await expect(page.locator(`#game-${game.id} svg`)).toHaveCount(1);
	await expect(page.locator(`#game-${game.id} img`)).toHaveCount(0);
	await expect(detail(page).locator('svg')).toHaveCount(1);
	expect((await page.request.get(`/games/${game.id}/image?v=${imageId}`)).status()).toBe(404);
});

test('a format that does not work is reported; the old picture and the saved details stay', async ({ page }) => {
	const { key } = await account(page);
	const { game, imageId } = await gameWithPicture(page, key);
	await openForm(page, `/games/${game.id}/edit`);
	for (const bad of [
		file('photo.heic', 'image/heic', heic),
		file('logo.svg', 'image/svg+xml', svg),
		file('letter.jpg', 'image/jpeg', renamedText)
	]) {
		await page.getByLabel('Title').fill(`New ${bad.name}`);
		await chooser(page).setInputFiles(bad);
		await page.getByRole('button', { name: 'Save' }).click();
		await expect(page.getByText(`${SAVED}${FORMAT}`)).toBeVisible();
		await expect(chooser(page)).toBeFocused();
		// The rejected picture does not stay selected, and there is no broken preview.
		await expect(chooser(page)).toHaveValue('');
		await expect(page.getByRole('img', { name: 'Preview of the chosen file' })).toHaveCount(0);
		await expect(page.getByLabel('Title')).toHaveValue(`New ${bad.name}`);
		expect(imageIdOf(game.id)).toBe(imageId);
	}
	// The details are saved, the picture is the old one.
	expect((await restOk(key, 'GET', `/games/${game.id}`)).title).toBe('New letter.jpg');
	expect((await page.request.get(`/games/${game.id}/image?v=${imageId}`)).status()).toBe(200);
	// After that a good picture works in the same place.
	await chooser(page).setInputFiles(file('good.jpg', 'image/jpeg', await picture('jpeg')));
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(toast(page, 'Saved.')).toBeVisible();
	expect(imageIdOf(game.id)).not.toBe(imageId);
});

test('a file the browser cannot show as a picture gets no broken preview', async ({ page }) => {
	const { key } = await account(page);
	const game = await newGame(key, await newLocation(key));
	await openForm(page, `/games/${game.id}/edit`);
	await chooser(page).setInputFiles(file('photo.heic', 'image/heic', heic));
	await expect(page.getByText('This picture can’t be previewed here.')).toBeVisible();
	await expect(page.getByRole('img', { name: 'Preview of the chosen file' })).toHaveCount(0);
	// A new choice brings the preview back.
	await chooser(page).setInputFiles(file('good.jpg', 'image/jpeg', await picture('jpeg')));
	await expect(page.getByRole('img', { name: 'Preview of the chosen file' })).toBeVisible();
	await expect(page.getByText('can’t be previewed here')).toHaveCount(0);
});

test('a new game with the wrong format is created all the same; it leads to the form and says why the picture is missing', async ({ page }) => {
	const { key } = await account(page);
	await newLocation(key, 'Home');
	await openForm(page, '/games/new');
	await page.getByLabel('Title').fill('Azul');
	await chooser(page).setInputFiles(file('photo.heic', 'image/heic', heic));
	await page.getByRole('button', { name: 'Add game' }).click();
	await expect(page).toHaveURL(/\/games\/\d+\/edit$/);
	// The person learns what is saved and what is not, and the notice stays until they have read it.
	await expect(page.getByRole('status').filter({ hasText: `${SAVED}${FORMAT}` })).toBeVisible();
	expect((await restOk(key, 'GET', '/games')).games).toMatchObject([{ title: 'Azul' }]);
	await page.reload();
	await expect(page.getByText(SAVED)).toHaveCount(0);
	// Here another picture can be chosen without creating a second game.
	await chooser(page).setInputFiles(file('good.png', 'image/png', await picture('png')));
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(toast(page, 'Saved.')).toBeVisible();
	expect((await restOk(key, 'GET', '/games')).games).toHaveLength(1);
	await expect(page.locator('a[id^=game-] img')).toHaveCount(1);
});

test('if only the picture failed, saving again takes back what the person has undone since', async ({ page }) => {
	const { key } = await account(page);
	const game = await newGame(key, await newLocation(key), { title: 'Azul', tags: ['Tiles'] });
	await openForm(page, `/games/${game.id}/edit`);
	await page.getByLabel('Title').fill('Azul Mini');
	await page.getByRole('combobox', { name: 'Tags' }).fill('Solo');
	await page.getByRole('combobox', { name: 'Tags' }).press('Enter');
	await page.getByLabel('Note').fill('Borrowed');
	await chooser(page).setInputFiles(file('photo.heic', 'image/heic', heic));
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(page.getByText(`${SAVED}${FORMAT}`)).toBeVisible();
	expect(await restOk(key, 'GET', `/games/${game.id}`)).toMatchObject({ title: 'Azul Mini', tags: ['Tiles', 'Solo'], note: 'Borrowed' });
	// Meanwhile somebody else changes something that this form does not show.
	await restOk(key, 'PATCH', `/games/${game.id}`, { year: 2017 });

	await page.getByLabel('Title').fill('Azul');
	await page.getByRole('button', { name: 'Remove Solo' }).click();
	await page.getByLabel('Note').fill('');
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(toast(page, 'Saved.')).toBeVisible();
	expect(await restOk(key, 'GET', `/games/${game.id}`)).toMatchObject({ title: 'Azul', tags: ['Tiles'], note: null, year: 2017 });
});

test('if the browser’s storage is blocked, a message still says that only the picture is missing', async ({ page }) => {
	// Some browsers forbid access to sessionStorage (strict privacy). The notice then does not travel along
	// across the change of page, so a message shows it that survives the change within the app.
	await page.addInitScript(() => {
		Object.defineProperty(window, 'sessionStorage', {
			get() {
				throw new DOMException('Access denied', 'SecurityError');
			}
		});
	});
	const { key } = await account(page);
	await newLocation(key, 'Home');
	await openForm(page, '/games/new');
	await page.getByLabel('Title').fill('Azul');
	await chooser(page).setInputFiles(file('photo.heic', 'image/heic', heic));
	await page.getByRole('button', { name: 'Add game' }).click();
	await expect(page).toHaveURL(/\/games\/\d+\/edit$/);
	await expect(page.getByRole('status').filter({ hasText: `${SAVED}${FORMAT}` })).toBeVisible();
	expect((await restOk(key, 'GET', '/games')).games).toMatchObject([{ title: 'Azul' }]);
});

test('if the picture fails after the person has left the form, a message says so without sending them anywhere', async ({ page }) => {
	const { key } = await account(page);
	await newLocation(key, 'Home');
	// The server rejects the picture, but only once the person has already left the form.
	let release!: () => void;
	const gate = new Promise<void>((resolve) => (release = resolve));
	let held = false;
	await page.route(/\/games\/\d+\/image$/, async (route) => {
		if (route.request().method() !== 'POST') return route.continue();
		held = true;
		await gate;
		await route.continue().catch(() => {});
	});
	await openForm(page, '/games/new');
	await page.getByLabel('Title').fill('Azul');
	await chooser(page).setInputFiles(file('photo.heic', 'image/heic', heic));
	await page.getByRole('button', { name: 'Add game' }).click();
	await expect.poll(() => held).toBe(true);
	await page.getByRole('link', { name: 'Stats' }).first().click();
	await expect(page).toHaveURL('/stats');
	release();
	await expect(toast(page, `${SAVED}${FORMAT}`)).toBeVisible();
	// The person stays where they are.
	await expect(page).toHaveURL('/stats');
});

test('the form reports a picture above 10 MB immediately and selects nothing', async ({ page }) => {
	const { key } = await account(page);
	const game = await newGame(key, await newLocation(key));
	await openForm(page, `/games/${game.id}/edit`);
	await chooser(page).setInputFiles(file('huge.jpg', 'image/jpeg', Buffer.alloc(10 * 1024 * 1024 + 1, 1)));
	await expect(page.getByText(TOO_BIG)).toBeVisible();
	await expect(page.getByRole('img', { name: 'Preview of the chosen file' })).toHaveCount(0);
	await expect(chooser(page)).toHaveValue('');
});

test('the server rejects a picture that is too large even if somebody gets around the check in the form', async ({ page }) => {
	const { key } = await account(page);
	const game = await newGame(key, await newLocation(key));
	const send = (data: Buffer) =>
		page.request.post(`/games/${game.id}/image`, { data, headers: { 'content-type': 'application/octet-stream' } });
	const big = await send(Buffer.alloc(10 * 1024 * 1024 + 1, 1));
	expect(big.status()).toBe(413);
	expect((await big.json()).message).toBe(TOO_BIG);
	// Too heavy to process: interlaced above 25 megapixels.
	const heavy = await send(pngHeader(6000, 5000, { interlaced: true }));
	expect(heavy.status()).toBe(400);
	expect((await heavy.json()).message).toBe(HEAVY);
	const huge = await send(Buffer.alloc(12 * 1024 * 1024, 1));
	expect(huge.status()).toBe(413);
	expect((await huge.json()).message).toBe(TOO_BIG);
	expect(imageIdOf(game.id)).toBeNull();
});

test('only the picture may send more than 512 KB; REST, MCP and forms reject it', async ({ page }) => {
	const { key } = await account(page);
	const game = await newGame(key, await newLocation(key));
	// A picture of several megabytes (noise cannot be compressed) goes through.
	const noise = Buffer.alloc(1400 * 1400 * 3);
	for (let index = 0; index < noise.length; index += 1) noise[index] = (index * 7919 + (index >> 3) * 104729) & 255;
	const big = await sharp(noise, { raw: { width: 1400, height: 1400, channels: 3 } }).png({ compressionLevel: 0 }).toBuffer();
	expect(big.length).toBeGreaterThan(5 * 1024 * 1024);
	const upload = await page.request.post(`/games/${game.id}/image`, {
		data: big,
		headers: { 'content-type': 'application/octet-stream' }
	});
	expect(upload.status()).toBe(200);

	const body = JSON.stringify({ title: 'x'.repeat(600 * 1024) });
	const reply = await rest(key, 'POST', '/games', body);
	expect(reply.status).toBe(413);
	expect(reply.body.error.code).toBe('too_large');

	// The same if the sender does not say how long the body is: it is counted while reading.
	const unannounced = await fetch(`${app}/api/v1/games`, {
		method: 'POST',
		headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
		body: new Blob([body]).stream(),
		// @ts-expect-error Node demands `duplex` for streams, the DOM types do not know it.
		duplex: 'half'
	});
	expect(unannounced.status).toBe(413);
	expect((await unannounced.json()).error.code).toBe('too_large');

	// MCP: the tool does not run, the request is rejected.
	const mcp = await fetch(`${app}/mcp`, {
		method: 'POST',
		headers: {
			authorization: `Bearer ${key}`,
			'content-type': 'application/json',
			accept: 'application/json, text/event-stream'
		},
		body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'create_game', arguments: { title: 'y'.repeat(600 * 1024) } } })
	});
	expect(mcp.status).toBeGreaterThanOrEqual(400);
	expect(mcp.status).toBeLessThan(500);
	const client = await connect(key);
	try {
		// The server keeps working afterwards, and no game was created.
		const games = await client.callTool({ name: 'search_games', arguments: {} });
		expect(JSON.stringify(games)).not.toContain('yyyy');
	} finally {
		await client.close();
	}
	expect((await restOk(key, 'GET', '/games')).games).toHaveLength(1);

	// A form of the site: 413 instead of saving.
	const form = await page.request.post('/games/new', {
		headers: { origin: app, 'content-type': 'application/x-www-form-urlencoded' },
		data: `title=${'z'.repeat(600 * 1024)}`,
		maxRedirects: 0
	});
	expect(form.status()).toBe(413);
	expect((await restOk(key, 'GET', '/games')).games).toHaveLength(1);
});

test('another account and anybody not signed in never see the picture', async ({ page, browser }) => {
	const { key } = await account(page);
	const { game, imageId } = await gameWithPicture(page, key);
	const url = `/games/${game.id}/image?v=${imageId}&size=large`;

	const other = await browser.newContext({ baseURL: app });
	try {
		const otherPage = await other.newPage();
		await signInAs(other, unique('images-stranger').replace(' ', '-'));
		const reply = await otherPage.request.get(url);
		expect(reply.status()).toBe(404);
		expect(reply.headers()['cache-control']).toBe('private, no-store');
		expect((await otherPage.request.post(`/games/${game.id}/image`, { data: await photo(), headers: { 'content-type': 'application/octet-stream' } })).status()).toBe(404);
		expect((await otherPage.request.delete(`/games/${game.id}/image`, { headers: { 'content-type': 'application/octet-stream' } })).status()).toBe(404);
		expect((await otherPage.request.get(`/games/${game.id}/image?v=${imageId}&size=small`)).status()).toBe(404);
	} finally {
		await other.close();
	}

	// Without a session: to the sign-in, never the picture; writing gives 401 instead of a redirect.
	const anonymous = await browser.newContext({ baseURL: app });
	try {
		const reply = await anonymous.request.get(url, { maxRedirects: 0 });
		expect(reply.status()).toBe(303);
		expect(reply.headers().location).toContain('/auth/login');
		const write = await anonymous.request.post(`/games/${game.id}/image`, {
			data: await photo(),
			headers: { 'content-type': 'application/octet-stream', accept: 'application/json' },
			maxRedirects: 0
		});
		expect(write.status()).toBe(401);
		expect(imageIdOf(game.id)).toBe(imageId);
	} finally {
		await anonymous.close();
	}
	// REST and MCP do not know the path: a key does not open it.
	const withKey = await fetch(`${app}${url}`, { headers: { authorization: `Bearer ${key}` }, redirect: 'manual' });
	expect(withKey.status).toBe(303);
});

test('REST and MCP upload no pictures, and the export only says whether there is one', async ({ page }) => {
	const { key } = await account(page);
	const { game, imageId } = await gameWithPicture(page, key);
	const upload = await fetch(`${app}/api/v1/games/${game.id}/image`, {
		method: 'POST',
		headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
		body: '{}'
	});
	expect(upload.status).toBe(404);
	// REST and MCP only say whether there is a picture, never its id.
	const viaRest = await rest(key, 'GET', `/games/${game.id}`);
	expect(viaRest.body).toMatchObject({ id: game.id, hasImage: true });
	expect(Object.keys(viaRest.body)).not.toContain('imageId');
	const listed = await rest(key, 'GET', '/games');
	expect(listed.body.games[0]).toMatchObject({ hasImage: true });
	expect(JSON.stringify(listed.body)).not.toContain(imageId);
	const client = await connect(key);
	try {
		const tools = (await client.listTools()).tools.map((tool) => tool.name);
		expect(tools.filter((name) => /image|picture|photo/i.test(name))).toEqual([]);
		const read = await client.callTool({ name: 'get_game', arguments: { id: game.id } });
		expect(JSON.stringify(read)).toContain('"hasImage":true');
		expect(JSON.stringify(read)).not.toContain(imageId);
	} finally {
		await client.close();
	}
	const exported = await page.request.get('/more/export/file');
	const text = await exported.text();
	expect(JSON.parse(text).games.find((entry: { id: number }) => entry.id === game.id)).toMatchObject({ hasImage: true });
	expect(text).not.toContain(imageId);
	expect(text).not.toContain('imageId');
});

test('when a game is deleted the files disappear, when it is archived they stay', async ({ page }) => {
	const { key } = await account(page);
	const kept = await gameWithPicture(page, key, 'Archived');
	const gone = await gameWithPicture(page, key, 'Deleted');
	await restOk(key, 'POST', '/plays', { gameId: kept.game.id }, 201);
	const owner = accountOf(kept.game.id);
	expect(filesOf(owner)).toHaveLength(4);

	await page.goto(`/games/${gone.game.id}`);
	await detail(page).getByRole('link', { name: 'Edit', exact: true }).click();
	await page.getByRole('button', { name: 'Delete' }).click();
	await page.getByRole('button', { name: 'Yes, delete' }).click();
	await expect(toast(page, '“Deleted” has been deleted.')).toBeVisible();
	expect(filesOf(owner)).toEqual([`${kept.imageId}-large.webp`, `${kept.imageId}-small.webp`]);

	await page.goto(`/games/${kept.game.id}`);
	await detail(page).getByRole('link', { name: 'Edit', exact: true }).click();
	await page.getByRole('button', { name: 'Archive' }).click();
	await expect(toast(page, '“Archived” is now in the archive.')).toBeVisible();
	expect(filesOf(owner)).toHaveLength(2);
	expect((await page.request.get(`/games/${kept.game.id}/image?v=${kept.imageId}`)).status()).toBe(200);
});

/** Ends exactly this session on the server; the cookie stays in the browser. */
async function endSession(page: Page) {
	const token = (await page.context().cookies(app)).find(({ name }) => name === 'brb_session')!.value;
	const hash = createHash('sha256').update(token).digest('hex');
	expect(withDb((db) => db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hash).changes)).toBe(1);
}

test('if the sign-in expires while saving, the inputs come back, the picture does not, and the message says so', async ({ page }) => {
	const { key, user } = await account(page);
	await newLocation(key, 'Home');
	await openForm(page, '/games/new');
	await page.getByLabel('Title').fill('Cascadia');
	await chooser(page).setInputFiles(file('photo.jpg', 'image/jpeg', await photo()));
	await endSession(page);
	await page.getByRole('button', { name: 'Add game' }).click();
	await expect(page).toHaveURL(new RegExp(`^${provider}/`));
	await signInAs(page.context(), user);
	await openForm(page, '/games/new');
	await expect(page.getByText('Your entries are still here. Save them again.')).toBeVisible();
	await expect(page.getByText('The picture isn’t kept: choose it again.')).toBeVisible();
	await expect(page.getByLabel('Title')).toHaveValue('Cascadia');
	await expect(chooser(page)).toHaveValue('');
	// Without a new choice the game is created without a picture; with a choice, with a picture.
	await chooser(page).setInputFiles(file('photo.jpg', 'image/jpeg', await photo()));
	await page.getByRole('button', { name: 'Add game' }).click();
	await expect(toast(page, '“Cascadia” is now on the shelf.')).toBeVisible();
	await expect(page.locator('a[id^=game-] img')).toHaveCount(1);
	expect((await restOk(key, 'GET', '/games')).games).toHaveLength(1);
});

test('without a picture the message after signing in says nothing about a picture', async ({ page }) => {
	const { key, user } = await account(page);
	await newLocation(key, 'Home');
	await openForm(page, '/games/new');
	await page.getByLabel('Title').fill('Cascadia');
	await endSession(page);
	await page.getByRole('button', { name: 'Add game' }).click();
	await expect(page).toHaveURL(new RegExp(`^${provider}/`));
	await signInAs(page.context(), user);
	await openForm(page, '/games/new');
	await expect(page.getByText('Your entries are still here.')).toBeVisible();
	await expect(page.getByText('The picture isn’t kept')).toHaveCount(0);
});

/** Opens the page without its JavaScript running; `release` lets it go and waits until the page is ready. */
async function openWithoutScripts(page: Page, path: string) {
	let open!: () => void;
	const gate = new Promise<void>((resolve) => (open = resolve));
	await page.route('**/_app/**/*.js', async (route) => {
		await gate;
		await route.continue();
	});
	await page.goto(path, { waitUntil: 'commit' });
	await page.waitForLoadState('domcontentloaded');
	await page.evaluate(() => ((window as unknown as { sameDocument: boolean }).sameDocument = true));
	return {
		release: async () => {
			open();
			await expect.poll(() => page.evaluate(() => !(window as any).earlySubmits).catch(() => true)).toBe(true);
		}
	};
}

test('an early tap on “Add game” takes the picture already chosen along', async ({ page }) => {
	const { key } = await account(page);
	await newLocation(key, 'Home');
	const { release } = await openWithoutScripts(page, '/games/new');
	await page.getByLabel('Title').fill('Azul');
	await chooser(page).setInputFiles(file('photo.jpg', 'image/jpeg', await photo()));
	await page.getByRole('button', { name: 'Add game' }).click();
	await release();
	await expect(page).toHaveURL(/\/games\/\d+$/);
	await expect(toast(page, '“Azul” is now on the shelf.')).toBeVisible();
	await expect(page.locator('a[id^=game-] img')).toHaveCount(1);
	expect(await page.evaluate(() => (window as unknown as { sameDocument?: boolean }).sameDocument === true)).toBe(true);
});

test('at 320 px the form with a picture fits, the tap targets are large enough, and the poster stays within the width', async ({ page }) => {
	await page.setViewportSize({ width: 320, height: 568 });
	const { key } = await account(page);
	const { game } = await gameWithPicture(page, key, 'A game with a rather long title for narrow screens');
	await openForm(page, `/games/${game.id}/edit`);
	const scrolls = () => page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
	expect(await scrolls()).toBe(false);
	for (const name of ['Remove picture']) {
		const box = (await page.getByRole('button', { name }).boundingBox())!;
		expect(box.height).toBeGreaterThanOrEqual(44);
	}
	expect((await chooser(page).boundingBox())!.height).toBeGreaterThanOrEqual(44);
	await page.goto(`/games/${game.id}`);
	expect(await scrolls()).toBe(false);
	await page.goto('/games');
	expect(await scrolls()).toBe(false);
	await expect(page.locator(`#game-${game.id} img`)).toBeVisible();
});


/** Holds the request that sends the picture until `release` is called; `held()` says whether it is already there. */
async function holdPictureRequest(page: Page) {
	let release!: () => void;
	const gate = new Promise<void>((resolve) => (release = resolve));
	let isHeld = false;
	await page.route(/\/games\/\d+\/image$/, async (route) => {
		if (route.request().method() !== 'POST') return route.continue();
		isHeld = true;
		await gate;
		// After a reload the request no longer exists.
		await route.continue().catch(() => {});
	});
	return { release, held: () => isHeld };
}

const drafts = (page: Page) =>
	page.evaluate(() => Object.keys(sessionStorage).filter((key) => key.startsWith('draft:')));

test('a reload while the picture is on its way does not offer to save the new game once more', async ({ page }) => {
	const { key } = await account(page);
	await newLocation(key, 'Home');
	const request = await holdPictureRequest(page);
	await openForm(page, '/games/new');
	await page.getByLabel('Title').fill('Azul');
	await chooser(page).setInputFiles(file('photo.jpg', 'image/jpeg', await photo()));
	await page.getByRole('button', { name: 'Add game' }).click();
	// The details are saved, the picture has not been sent yet.
	await expect.poll(request.held).toBe(true);
	await expect.poll(async () => (await restOk(key, 'GET', '/games')).games.length).toBe(1);
	// The drafts are already gone.
	expect(await drafts(page)).toEqual([]);
	await page.reload();
	await expect(page.getByLabel('Title')).toHaveValue('');
	await expect(page.getByText('Your entries are still here')).toHaveCount(0);
	request.release();
	expect((await restOk(key, 'GET', '/games')).games).toHaveLength(1);
});

test('while the picture is on its way, it says so; whoever then leaves the page is not brought back', async ({ page }) => {
	const { key } = await account(page);
	await newLocation(key, 'Home');
	const request = await holdPictureRequest(page);
	await openForm(page, '/games/new');
	await page.getByLabel('Title').fill('Azul');
	await chooser(page).setInputFiles(file('photo.jpg', 'image/jpeg', await photo()));
	await page.getByRole('button', { name: 'Add game' }).click();
	await expect(page.getByRole('status').filter({ hasText: 'Sending picture …' })).toBeVisible();
	await expect(page.getByRole('button', { name: 'Add game' })).toBeDisabled();
	// Away from the page, within the app.
	await page.getByRole('link', { name: 'Stats' }).first().click();
	await expect(page).toHaveURL('/stats');
	request.release();
	// The picture arrives all the same, but nobody is sent back to the games, and there is no message.
	await expect.poll(async () => (await restOk(key, 'GET', '/games')).games[0].hasImage).toBe(true);
	await page.waitForTimeout(300);
	await expect(page).toHaveURL('/stats');
	await expect(toast(page, 'is now on the shelf')).toHaveCount(0);
});

test('while removing it says “Removing picture …”', async ({ page }) => {
	const { key } = await account(page);
	const { game } = await gameWithPicture(page, key);
	await openForm(page, `/games/${game.id}/edit`);
	await page.getByRole('button', { name: 'Remove picture' }).click();
	let release!: () => void;
	const gate = new Promise<void>((resolve) => (release = resolve));
	await page.route(/\/games\/\d+\/image$/, async (route) => {
		await gate;
		await route.continue();
	});
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(page.getByRole('status').filter({ hasText: 'Removing picture …' })).toBeVisible();
	release();
	await expect(toast(page, 'Saved.')).toBeVisible();
});

/**
 * Ends the session as soon as the request with the picture leaves the browser: the details are already saved.
 * The return value turns that off again.
 */
async function expireWhenPictureIsSent(page: Page) {
	const address = /\/games\/\d+\/image$/;
	const handler = async (route: Route) => {
		if (route.request().method() === 'POST') await endSession(page);
		await route.continue();
	};
	await page.route(address, handler);
	return () => page.unroute(address, handler);
}

test('if the sign-in expires between details and picture, you learn after signing in that only the picture is missing (new game)', async ({ page }) => {
	const { key, user } = await account(page);
	await newLocation(key, 'Home');
	await openForm(page, '/games/new');
	await page.getByLabel('Title').fill('Cascadia');
	await chooser(page).setInputFiles(file('photo.jpg', 'image/jpeg', await photo()));
	const stopExpiring = await expireWhenPictureIsSent(page);
	await page.getByRole('button', { name: 'Add game' }).click();
	await expect(page).toHaveURL(new RegExp(`^${provider}/`));
	await stopExpiring();
	const games = (await restOk(key, 'GET', '/games')).games;
	expect(games).toMatchObject([{ title: 'Cascadia', hasImage: false }]);

	await signInAs(page.context(), user);
	await openForm(page, `/games/${games[0].id}/edit`);
	await expect(
		page.getByRole('status').filter({ hasText: `${SAVED}Your sign-in had expired. Choose the picture again.` })
	).toBeVisible();
	// The notice appears once.
	await page.reload();
	await expect(page.getByText(SAVED)).toHaveCount(0);
	// Here the picture works without creating a second game.
	await chooser(page).setInputFiles(file('photo.jpg', 'image/jpeg', await photo()));
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(toast(page, 'Saved.')).toBeVisible();
	expect((await restOk(key, 'GET', '/games')).games).toMatchObject([{ title: 'Cascadia', hasImage: true }]);
});

test('if the sign-in expires between details and picture, you learn about it when editing a game too', async ({ page }) => {
	const { key, user } = await account(page);
	const game = await newGame(key, await newLocation(key, 'Home'), { title: 'Azul' });
	await openForm(page, `/games/${game.id}/edit`);
	await page.getByLabel('Title').fill('Azul (new)');
	await chooser(page).setInputFiles(file('photo.jpg', 'image/jpeg', await photo()));
	await expireWhenPictureIsSent(page);
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(page).toHaveURL(new RegExp(`^${provider}/`));
	// The details are saved, the picture is not.
	expect(await restOk(key, 'GET', `/games/${game.id}`)).toMatchObject({ title: 'Azul (new)', hasImage: false });

	await signInAs(page.context(), user);
	await openForm(page, `/games/${game.id}/edit`);
	await expect(
		page.getByRole('status').filter({ hasText: `${SAVED}Your sign-in had expired. Choose the picture again.` })
	).toBeVisible();
	await expect(page.getByLabel('Title')).toHaveValue('Azul (new)');
});

test('a notice about the picture appears in no other account', async ({ page }) => {
	const { key } = await account(page);
	await newLocation(key, 'Home');
	await openForm(page, '/games/new');
	await page.getByLabel('Title').fill('Cascadia');
	await chooser(page).setInputFiles(file('photo.jpg', 'image/jpeg', await photo()));
	await expireWhenPictureIsSent(page);
	await page.getByRole('button', { name: 'Add game' }).click();
	await expect(page).toHaveURL(new RegExp(`^${provider}/`));
	const id = (await restOk(key, 'GET', '/games')).games[0].id;

	// Another account signs in in the same tab. The same address does not exist for it, and the notice
	// of the first account is gone the next time a page is loaded.
	const other = unique('images-stranger').replace(' ', '-');
	await signInAs(page.context(), other);
	await newLocation(keyFor(other), 'Elsewhere');
	await page.goto(`/games/${id}/edit`);
	await expect(page.getByText(SAVED)).toHaveCount(0);
	await page.goto('/games');
	await expect.poll(() => drafts(page)).toEqual([]);
});

test('if the server reports that too many pictures are waiting right now, that appears at the field', async ({ page }) => {
	const { key } = await account(page);
	const game = await newGame(key, await newLocation(key));
	await page.route(/\/games\/\d+\/image$/, (route) =>
		route.fulfill({
			status: 503,
			contentType: 'application/json',
			body: JSON.stringify({ message: 'A lot of pictures are being processed right now. Try again in a minute.' })
		})
	);
	await openForm(page, `/games/${game.id}/edit`);
	await chooser(page).setInputFiles(file('photo.jpg', 'image/jpeg', await photo()));
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(
		page.getByText(`${SAVED}A lot of pictures are being processed right now. Try again in a minute.`)
	).toBeVisible();
});

test('the message about the picture disappears as soon as you choose a new file', async ({ page }) => {
	const { key } = await account(page);
	const game = await newGame(key, await newLocation(key));
	await openForm(page, `/games/${game.id}/edit`);
	await chooser(page).setInputFiles(file('photo.heic', 'image/heic', heic));
	await page.getByRole('button', { name: 'Save' }).click();
	await expect(page.getByText(`${SAVED}${FORMAT}`)).toBeVisible();
	await chooser(page).setInputFiles(file('good.jpg', 'image/jpeg', await picture('jpeg')));
	await expect(page.getByText(SAVED)).toHaveCount(0);
});

test('“Discard choice” also takes away the notice about the missing preview', async ({ page }) => {
	const { key } = await account(page);
	const game = await newGame(key, await newLocation(key));
	await openForm(page, `/games/${game.id}/edit`);
	await chooser(page).setInputFiles(file('photo.heic', 'image/heic', heic));
	await expect(page.getByText('can’t be previewed here')).toBeVisible();
	await page.getByRole('button', { name: 'Discard choice' }).click();
	await expect(page.getByText('can’t be previewed here')).toHaveCount(0);
	await expect(chooser(page)).toBeFocused();
});

test('a saved picture that does not load falls back to the poster in collection and game page and has a text of its own in the form', async ({ page }) => {
	const { key } = await account(page);
	const { game } = await gameWithPicture(page, key, 'Azul');
	await page.route(/\/image\?/, (route) => (route.request().method() === 'GET' ? route.abort() : route.continue()));
	await page.goto(`/games/${game.id}`);
	await expect(page.locator(`#game-${game.id} svg`)).toHaveCount(1);
	await expect(page.locator(`#game-${game.id} img`)).toHaveCount(0);
	await expect(detail(page).locator('svg')).toHaveCount(1);
	await expect(detail(page).locator('img')).toHaveCount(0);

	// Calendar, list and rank 1 fall back to the poster too.
	await restOk(key, 'POST', '/plays', { gameId: game.id }, 201);
	for (const [path, count] of [['/diary', 2], ['/stats', 2]] as const) {
		await page.goto(path);
		await page.getByRole('main').getByRole('listitem').last().scrollIntoViewIfNeeded();
		await expect(page.getByRole('main').locator('svg')).toHaveCount(count);
		await expect(page.getByRole('main').locator('img')).toHaveCount(0);
	}

	await openForm(page, `/games/${game.id}/edit`);
	await expect(
		page.getByText('The saved picture can’t be loaded right now. You can choose a new one or remove it.')
	).toBeVisible();
	await expect(page.getByRole('img', { name: 'Currently saved' })).toHaveCount(0);
	// Removing and replacing still work.
	await expect(page.getByRole('button', { name: 'Remove picture' })).toBeVisible();
});

test('on signing out the browser is told to clear its cache', async ({ page }) => {
	await account(page);
	const reply = await page.request.post('/auth/logout', { headers: { origin: app }, maxRedirects: 0 });
	expect(reply.status()).toBe(303);
	expect(reply.headers()['clear-site-data']).toBe('"cache"');
});
