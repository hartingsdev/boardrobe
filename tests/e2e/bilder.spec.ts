import { createHash } from 'node:crypto';
import { existsSync, readdirSync } from 'node:fs';
import { expect, test, type Locator, type Page, type Route } from '../support/test';
import sharp from 'sharp';
import { app, connect, keyFor, newGame, newLocation, provider, rest, restOk, signInAs, unique, withDb } from '../support/api';
import { CAMERA, heic, inspect, photo, picture, pngHeader, renamedText, svg } from '../support/pictures';

// Eigene Bilder: hochladen im Formular, Sammlung und Spielseite, ersetzen, entfernen, fremde Konten und
// Grenzen. Alle Bilder entstehen im Test.

const FORMAT = 'Dieses Format geht nicht. Nimm ein JPEG, PNG oder WebP.';
const TOO_BIG = 'Das Bild ist zu groß. Es darf höchstens 10 MB haben.';
const HEAVY = 'Dieses Bild braucht beim Verarbeiten zu viel Speicher. Speichere es kleiner (höchstens 25 Megapixel) und wähle es noch einmal.';
const SAVED = 'Die Angaben sind gespeichert, das Bild nicht: ';
const imagesDir = '.e2e-data/data/images';

async function account(page: Page) {
	const user = unique('bilder').replace(' ', '-');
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
const chooser = (page: Page) => page.getByLabel('Eigenes Bild (optional)');
const loaded = (image: Locator) => expect.poll(() => image.evaluate((el: HTMLImageElement) => el.complete && el.naturalWidth > 0)).toBe(true);

/** Legt ein Spiel an und lädt ihm ein Bild hoch, ohne das Formular; liefert Spiel und Kennung des Bildes. */
async function gameWithPicture(page: Page, key: string, title = 'Azul', bytes?: Buffer) {
	const game = await newGame(key, await newLocation(key, unique('Zuhause')), { title });
	const reply = await page.request.post(`/spiele/${game.id}/bild`, {
		data: bytes ?? (await photo(1600, 1000, 6)),
		headers: { 'content-type': 'application/octet-stream', accept: 'application/json' }
	});
	expect(reply.status()).toBe(200);
	return { game, imageId: ((await reply.json()) as { imageId: string }).imageId };
}

test('ein neues Spiel mit Bild: Vorschau im Formular, danach Bild in der Sammlung und auf der Spielseite statt des Plakats', async ({ page }) => {
	const { key } = await account(page);
	await newLocation(key, 'Zuhause');
	await page.goto('/spiele/neu');
	await page.getByLabel('Titel').fill('Azul');
	await chooser(page).setInputFiles(file('foto.jpg', 'image/jpeg', await photo(1600, 1000)));
	await expect(page.getByRole('img', { name: 'Vorschau des gewählten Bildes' })).toBeVisible();
	// Das Bild geht nicht mit dem Formular: Dessen Anfrage bleibt klein.
	const sizes: Record<string, number> = {};
	await page.route(/\/spiele\/(neu|\d+\/bild)$/, async (route) => {
		const request = route.request();
		if (request.method() === 'POST') sizes[new URL(request.url()).pathname.endsWith('/neu') ? 'form' : 'bild'] = request.postDataBuffer()?.length ?? 0;
		await route.continue();
	});
	await page.getByRole('button', { name: 'Spiel hinzufügen' }).click();

	await expect(page).toHaveURL(/\/spiele\/\d+$/);
	await expect(toast(page, '„Azul“ steht jetzt im Regal.')).toBeVisible();
	expect(sizes.form).toBeLessThan(2000);
	expect(sizes.bild).toBeGreaterThan(10_000);

	const id = Number(new URL(page.url()).pathname.split('/').pop());
	const box = page.locator(`#spiel-${id}`);
	await expect(box.locator('img')).toHaveAttribute('src', new RegExp(`^/spiele/${id}/bild\\?v=[0-9a-f]{32}&groesse=klein$`));
	await expect(box.locator('svg')).toHaveCount(0);
	await loaded(box.locator('img'));
	await expect(detail(page).getByRole('img', { name: 'Eigenes Bild von „Azul“' })).toHaveAttribute('src', /groesse=gross$/);
	await expect(detail(page).locator('svg')).toHaveCount(0);
	await loaded(detail(page).getByRole('img'));
	expect(imageIdOf(id)).toMatch(/^[0-9a-f]{32}$/);
});

test('ohne Bild bleibt das gezeichnete Plakat', async ({ page }) => {
	const { key } = await account(page);
	const game = await newGame(key, await newLocation(key), { title: 'Azul', tags: ['Legespiel'] });
	await page.goto(`/spiele/${game.id}`);
	await expect(page.locator(`#spiel-${game.id} svg`)).toHaveCount(1);
	await expect(page.locator(`#spiel-${game.id} img`)).toHaveCount(0);
	await expect(detail(page).locator('svg')).toHaveCount(1);
});

test('das Bild kommt gedreht, ohne Ort und Kamera und mit Kopfzeilen, die nur der eigene Browser behalten darf', async ({ page }) => {
	const { key } = await account(page);
	const { game, imageId } = await gameWithPicture(page, key, 'Azul', await photo(1600, 1000, 6));
	const url = `/spiele/${game.id}/bild?v=${imageId}`;
	for (const [size, width] of [['gross', 1000], ['klein', 160]] as const) {
		const reply = await page.request.get(`${url}&groesse=${size}`);
		expect(reply.status()).toBe(200);
		expect(reply.headers()['content-type']).toBe('image/webp');
		expect(reply.headers()['x-content-type-options']).toBe('nosniff');
		expect(reply.headers()['cache-control']).toBe('private, max-age=31536000, immutable');
		const bytes = await reply.body();
		expect(bytes.includes(CAMERA)).toBe(false);
		// 1600 × 1000 mit Drehung um 90°: angezeigt 1000 × 1600; das Bild wird nicht vergrößert.
		const meta = await inspect(bytes);
		expect(meta).toMatchObject({ format: 'webp', hasExif: false, hasXmp: false, hasIcc: false });
		expect(meta.height! > meta.width!).toBe(true);
		expect(meta.width).toBe(width);
	}
	// Die Seiten selbst bleiben ohne Zwischenspeicher.
	const page_ = await page.request.get(`/spiele/${game.id}`);
	expect(page_.headers()['cache-control']).toBe('private, no-store');
});

test('ein Bild ersetzen: neue Adresse, die alte gibt es nicht mehr, die alten Dateien sind gelöscht', async ({ page }) => {
	const { key } = await account(page);
	const { game, imageId } = await gameWithPicture(page, key);
	const owner = accountOf(game.id);
	expect(filesOf(owner)).toEqual([`${imageId}-gross.webp`, `${imageId}-klein.webp`]);

	await page.goto(`/spiele/${game.id}/bearbeiten`);
	await expect(page.getByRole('img', { name: 'Das jetzige Bild' })).toBeVisible();
	await chooser(page).setInputFiles(file('neu.png', 'image/png', await picture('png', 900, 700)));
	await expect(page.getByRole('img', { name: 'Vorschau des gewählten Bildes' })).toBeVisible();
	await page.getByRole('button', { name: 'Speichern' }).click();
	await expect(toast(page, 'Gespeichert.')).toBeVisible();

	const next = imageIdOf(game.id)!;
	expect(next).not.toBe(imageId);
	expect(filesOf(owner)).toEqual([`${next}-gross.webp`, `${next}-klein.webp`]);
	expect((await page.request.get(`/spiele/${game.id}/bild?v=${imageId}`)).status()).toBe(404);
	expect((await page.request.get(`/spiele/${game.id}/bild?v=${next}`)).status()).toBe(200);
	await expect(page.locator(`#spiel-${game.id} img`)).toHaveAttribute('src', new RegExp(next));
});

test('ein Bild entfernen bringt das Plakat zurück und löscht die Dateien', async ({ page }) => {
	const { key } = await account(page);
	const { game, imageId } = await gameWithPicture(page, key);
	const owner = accountOf(game.id);
	await page.goto(`/spiele/${game.id}/bearbeiten`);
	await page.getByRole('button', { name: 'Bild entfernen' }).click();
	await expect(page.getByText('Das Bild wird beim Speichern entfernt.')).toBeVisible();
	// Es lässt sich noch umentscheiden; dann bleibt das Bild.
	await page.getByRole('button', { name: 'Bild behalten' }).click();
	await expect(page.getByRole('img', { name: 'Das jetzige Bild' })).toBeVisible();
	await page.getByRole('button', { name: 'Bild entfernen' }).click();
	await page.getByRole('button', { name: 'Speichern' }).click();
	await expect(toast(page, 'Gespeichert.')).toBeVisible();

	expect(imageIdOf(game.id)).toBeNull();
	expect(filesOf(owner)).toEqual([]);
	await expect(page.locator(`#spiel-${game.id} svg`)).toHaveCount(1);
	await expect(page.locator(`#spiel-${game.id} img`)).toHaveCount(0);
	await expect(detail(page).locator('svg')).toHaveCount(1);
	expect((await page.request.get(`/spiele/${game.id}/bild?v=${imageId}`)).status()).toBe(404);
});

test('ein Format, das nicht geht, wird gemeldet; das alte Bild und die gespeicherten Angaben bleiben', async ({ page }) => {
	const { key } = await account(page);
	const { game, imageId } = await gameWithPicture(page, key);
	await page.goto(`/spiele/${game.id}/bearbeiten`);
	for (const bad of [
		file('foto.heic', 'image/heic', heic),
		file('logo.svg', 'image/svg+xml', svg),
		file('brief.jpg', 'image/jpeg', renamedText)
	]) {
		await page.getByLabel('Titel').fill(`Neu ${bad.name}`);
		await chooser(page).setInputFiles(bad);
		await page.getByRole('button', { name: 'Speichern' }).click();
		await expect(page.getByText(`${SAVED}${FORMAT}`)).toBeVisible();
		await expect(chooser(page)).toBeFocused();
		// Das abgelehnte Bild bleibt nicht ausgewählt, und es steht keine kaputte Vorschau da.
		await expect(chooser(page)).toHaveValue('');
		await expect(page.getByRole('img', { name: 'Vorschau des gewählten Bildes' })).toHaveCount(0);
		await expect(page.getByLabel('Titel')).toHaveValue(`Neu ${bad.name}`);
		expect(imageIdOf(game.id)).toBe(imageId);
	}
	// Die Angaben sind gespeichert, das Bild ist das alte.
	expect((await restOk(key, 'GET', `/games/${game.id}`)).title).toBe('Neu brief.jpg');
	expect((await page.request.get(`/spiele/${game.id}/bild?v=${imageId}`)).status()).toBe(200);
	// Danach geht ein gutes Bild an derselben Stelle.
	await chooser(page).setInputFiles(file('gut.jpg', 'image/jpeg', await picture('jpeg')));
	await page.getByRole('button', { name: 'Speichern' }).click();
	await expect(toast(page, 'Gespeichert.')).toBeVisible();
	expect(imageIdOf(game.id)).not.toBe(imageId);
});

test('eine Datei, die der Browser nicht als Bild zeigen kann, bekommt keine kaputte Vorschau', async ({ page }) => {
	const { key } = await account(page);
	const game = await newGame(key, await newLocation(key));
	await page.goto(`/spiele/${game.id}/bearbeiten`);
	await chooser(page).setInputFiles(file('foto.heic', 'image/heic', heic));
	await expect(page.getByText('Dieses Bild lässt sich hier nicht als Vorschau zeigen.')).toBeVisible();
	await expect(page.getByRole('img', { name: 'Vorschau des gewählten Bildes' })).toHaveCount(0);
	// Eine neue Wahl bringt die Vorschau zurück.
	await chooser(page).setInputFiles(file('gut.jpg', 'image/jpeg', await picture('jpeg')));
	await expect(page.getByRole('img', { name: 'Vorschau des gewählten Bildes' })).toBeVisible();
	await expect(page.getByText('lässt sich hier nicht als Vorschau zeigen')).toHaveCount(0);
});

test('ein neues Spiel mit falschem Format ist trotzdem angelegt; es geht zum Formular und sagt, warum das Bild fehlt', async ({ page }) => {
	const { key } = await account(page);
	await newLocation(key, 'Zuhause');
	await page.goto('/spiele/neu');
	await page.getByLabel('Titel').fill('Azul');
	await chooser(page).setInputFiles(file('foto.heic', 'image/heic', heic));
	await page.getByRole('button', { name: 'Spiel hinzufügen' }).click();
	await expect(page).toHaveURL(/\/spiele\/\d+\/bearbeiten$/);
	// Die Person erfährt, was gespeichert ist und was nicht, und der Hinweis bleibt, bis sie ihn gelesen hat.
	await expect(page.getByRole('status').filter({ hasText: `${SAVED}${FORMAT}` })).toBeVisible();
	expect((await restOk(key, 'GET', '/games')).games).toMatchObject([{ title: 'Azul' }]);
	await page.reload();
	await expect(page.getByText(SAVED)).toHaveCount(0);
	// Hier lässt sich ein anderes Bild wählen, ohne dass ein zweites Spiel entsteht.
	await chooser(page).setInputFiles(file('gut.png', 'image/png', await picture('png')));
	await page.getByRole('button', { name: 'Speichern' }).click();
	await expect(toast(page, 'Gespeichert.')).toBeVisible();
	expect((await restOk(key, 'GET', '/games')).games).toHaveLength(1);
	await expect(page.locator('a[id^=spiel-] img')).toHaveCount(1);
});

test('ist die Ablage des Browsers gesperrt, sagt eine Meldung trotzdem, dass nur das Bild fehlt', async ({ page }) => {
	// Manche Browser verbieten den Zugriff auf sessionStorage (strenger Datenschutz). Der Hinweis reist dann nicht
	// über den Seitenwechsel mit, also zeigt ihn eine Meldung, die den Wechsel innerhalb der App überlebt.
	await page.addInitScript(() => {
		Object.defineProperty(window, 'sessionStorage', {
			get() {
				throw new DOMException('Zugriff verboten', 'SecurityError');
			}
		});
	});
	const { key } = await account(page);
	await newLocation(key, 'Zuhause');
	await page.goto('/spiele/neu');
	await page.getByLabel('Titel').fill('Azul');
	await chooser(page).setInputFiles(file('foto.heic', 'image/heic', heic));
	await page.getByRole('button', { name: 'Spiel hinzufügen' }).click();
	await expect(page).toHaveURL(/\/spiele\/\d+\/bearbeiten$/);
	await expect(page.getByRole('status').filter({ hasText: `${SAVED}${FORMAT}` })).toBeVisible();
	expect((await restOk(key, 'GET', '/games')).games).toMatchObject([{ title: 'Azul' }]);
});

test('scheitert das Bild, nachdem die Person das Formular verlassen hat, sagt es eine Meldung, ohne sie irgendwohin zu schicken', async ({ page }) => {
	const { key } = await account(page);
	await newLocation(key, 'Zuhause');
	// Der Server lehnt das Bild ab, aber erst, wenn die Person das Formular schon verlassen hat.
	let release!: () => void;
	const gate = new Promise<void>((resolve) => (release = resolve));
	let held = false;
	await page.route(/\/spiele\/\d+\/bild$/, async (route) => {
		if (route.request().method() !== 'POST') return route.continue();
		held = true;
		await gate;
		await route.continue().catch(() => {});
	});
	await page.goto('/spiele/neu');
	await page.getByLabel('Titel').fill('Azul');
	await chooser(page).setInputFiles(file('foto.heic', 'image/heic', heic));
	await page.getByRole('button', { name: 'Spiel hinzufügen' }).click();
	await expect.poll(() => held).toBe(true);
	await page.getByRole('link', { name: 'Statistik' }).first().click();
	await expect(page).toHaveURL('/statistik');
	release();
	await expect(toast(page, `${SAVED}${FORMAT}`)).toBeVisible();
	// Die Person bleibt, wo sie ist.
	await expect(page).toHaveURL('/statistik');
});

test('ein Bild über 10 MB meldet das Formular sofort und wählt nichts aus', async ({ page }) => {
	const { key } = await account(page);
	const game = await newGame(key, await newLocation(key));
	await page.goto(`/spiele/${game.id}/bearbeiten`);
	await chooser(page).setInputFiles(file('riesig.jpg', 'image/jpeg', Buffer.alloc(10 * 1024 * 1024 + 1, 1)));
	await expect(page.getByText(TOO_BIG)).toBeVisible();
	await expect(page.getByRole('img', { name: 'Vorschau des gewählten Bildes' })).toHaveCount(0);
	await expect(chooser(page)).toHaveValue('');
});

test('der Server lehnt ein zu großes Bild ab, auch wenn jemand die Prüfung im Formular umgeht', async ({ page }) => {
	const { key } = await account(page);
	const game = await newGame(key, await newLocation(key));
	const send = (data: Buffer) =>
		page.request.post(`/spiele/${game.id}/bild`, { data, headers: { 'content-type': 'application/octet-stream' } });
	const big = await send(Buffer.alloc(10 * 1024 * 1024 + 1, 1));
	expect(big.status()).toBe(413);
	expect((await big.json()).message).toBe(TOO_BIG);
	// Zu schwer zu verarbeiten: Interlace über 25 Megapixel.
	const heavy = await send(pngHeader(6000, 5000, { interlaced: true }));
	expect(heavy.status()).toBe(400);
	expect((await heavy.json()).message).toBe(HEAVY);
	const huge = await send(Buffer.alloc(12 * 1024 * 1024, 1));
	expect(huge.status()).toBe(413);
	expect((await huge.json()).message).toBe(TOO_BIG);
	expect(imageIdOf(game.id)).toBeNull();
});

test('nur das Bild darf mehr als 512 KB schicken; REST, MCP und Formulare lehnen es ab', async ({ page }) => {
	const { key } = await account(page);
	const game = await newGame(key, await newLocation(key));
	// Ein Bild von mehreren Megabyte (Rauschen lässt sich nicht packen) geht durch.
	const noise = Buffer.alloc(1400 * 1400 * 3);
	for (let index = 0; index < noise.length; index += 1) noise[index] = (index * 7919 + (index >> 3) * 104729) & 255;
	const big = await sharp(noise, { raw: { width: 1400, height: 1400, channels: 3 } }).png({ compressionLevel: 0 }).toBuffer();
	expect(big.length).toBeGreaterThan(5 * 1024 * 1024);
	const upload = await page.request.post(`/spiele/${game.id}/bild`, {
		data: big,
		headers: { 'content-type': 'application/octet-stream' }
	});
	expect(upload.status()).toBe(200);

	const body = JSON.stringify({ title: 'x'.repeat(600 * 1024) });
	const reply = await rest(key, 'POST', '/games', body);
	expect(reply.status).toBe(413);
	expect(reply.body.error.code).toBe('too_large');

	// MCP: Das Werkzeug läuft nicht, die Anfrage wird abgelehnt.
	const mcp = await fetch(`${app}/mcp`, {
		method: 'POST',
		headers: {
			authorization: `Bearer ${key}`,
			'content-type': 'application/json',
			accept: 'application/json, text/event-stream'
		},
		body: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'spiel_anlegen', arguments: { title: 'y'.repeat(600 * 1024) } } })
	});
	expect(mcp.status).toBeGreaterThanOrEqual(400);
	expect(mcp.status).toBeLessThan(500);
	const client = await connect(key);
	try {
		// Der Server arbeitet danach weiter, und es entstand kein Spiel.
		const games = await client.callTool({ name: 'spiele_suchen', arguments: {} });
		expect(JSON.stringify(games)).not.toContain('yyyy');
	} finally {
		await client.close();
	}
	expect((await restOk(key, 'GET', '/games')).games).toHaveLength(1);

	// Ein Formular der Seite: 413 statt Speichern.
	const form = await page.request.post('/spiele/neu', {
		headers: { origin: app, 'content-type': 'application/x-www-form-urlencoded' },
		data: `title=${'z'.repeat(600 * 1024)}`,
		maxRedirects: 0
	});
	expect(form.status()).toBe(413);
	expect((await restOk(key, 'GET', '/games')).games).toHaveLength(1);
});

test('ein anderes Konto und niemand Angemeldetes sieht das Bild nie', async ({ page, browser }) => {
	const { key } = await account(page);
	const { game, imageId } = await gameWithPicture(page, key);
	const url = `/spiele/${game.id}/bild?v=${imageId}&groesse=gross`;

	const other = await browser.newContext({ baseURL: app });
	try {
		const otherPage = await other.newPage();
		await signInAs(other, unique('fremd').replace(' ', '-'));
		const reply = await otherPage.request.get(url);
		expect(reply.status()).toBe(404);
		expect(reply.headers()['cache-control']).toBe('private, no-store');
		expect((await otherPage.request.post(`/spiele/${game.id}/bild`, { data: await photo(), headers: { 'content-type': 'application/octet-stream' } })).status()).toBe(404);
		expect((await otherPage.request.delete(`/spiele/${game.id}/bild`, { headers: { 'content-type': 'application/octet-stream' } })).status()).toBe(404);
		expect((await otherPage.request.get(`/spiele/${game.id}/bild?v=${imageId}&groesse=klein`)).status()).toBe(404);
	} finally {
		await other.close();
	}

	// Ohne Sitzung: zur Anmeldung, nie das Bild; Schreiben ergibt 401 statt einer Weiterleitung.
	const anonymous = await browser.newContext({ baseURL: app });
	try {
		const reply = await anonymous.request.get(url, { maxRedirects: 0 });
		expect(reply.status()).toBe(303);
		expect(reply.headers().location).toContain('/auth/login');
		const write = await anonymous.request.post(`/spiele/${game.id}/bild`, {
			data: await photo(),
			headers: { 'content-type': 'application/octet-stream', accept: 'application/json' },
			maxRedirects: 0
		});
		expect(write.status()).toBe(401);
		expect(imageIdOf(game.id)).toBe(imageId);
	} finally {
		await anonymous.close();
	}
	// REST und MCP kennen den Pfad nicht: Ein Schlüssel öffnet ihn nicht.
	const withKey = await fetch(`${app}${url}`, { headers: { authorization: `Bearer ${key}` }, redirect: 'manual' });
	expect(withKey.status).toBe(303);
});

test('REST und MCP laden keine Bilder hoch, und der Export nennt nur, ob es eines gibt', async ({ page }) => {
	const { key } = await account(page);
	const { game, imageId } = await gameWithPicture(page, key);
	const upload = await fetch(`${app}/api/v1/games/${game.id}/image`, {
		method: 'POST',
		headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
		body: '{}'
	});
	expect(upload.status).toBe(404);
	// REST und MCP nennen nur, ob es ein Bild gibt, nie dessen Kennung.
	const viaRest = await rest(key, 'GET', `/games/${game.id}`);
	expect(viaRest.body).toMatchObject({ id: game.id, hasImage: true });
	expect(Object.keys(viaRest.body)).not.toContain('imageId');
	const listed = await rest(key, 'GET', '/games');
	expect(listed.body.games[0]).toMatchObject({ hasImage: true });
	expect(JSON.stringify(listed.body)).not.toContain(imageId);
	const client = await connect(key);
	try {
		const tools = (await client.listTools()).tools.map((tool) => tool.name);
		expect(tools.filter((name) => /bild|image/i.test(name))).toEqual([]);
		const read = await client.callTool({ name: 'spiel_lesen', arguments: { id: game.id } });
		expect(JSON.stringify(read)).toContain('"hasImage":true');
		expect(JSON.stringify(read)).not.toContain(imageId);
	} finally {
		await client.close();
	}
	const exported = await page.request.get('/mehr/export/datei');
	const text = await exported.text();
	expect(JSON.parse(text).games.find((entry: { id: number }) => entry.id === game.id)).toMatchObject({ hasImage: true });
	expect(text).not.toContain(imageId);
	expect(text).not.toContain('imageId');
});

test('beim Löschen eines Spiels verschwinden die Dateien, beim Archivieren bleiben sie', async ({ page }) => {
	const { key } = await account(page);
	const kept = await gameWithPicture(page, key, 'Archiviert');
	const gone = await gameWithPicture(page, key, 'Gelöscht');
	await restOk(key, 'POST', '/plays', { gameId: kept.game.id }, 201);
	const owner = accountOf(kept.game.id);
	expect(filesOf(owner)).toHaveLength(4);

	await page.goto(`/spiele/${gone.game.id}`);
	await detail(page).getByRole('button', { name: 'Löschen' }).click();
	await detail(page).getByRole('button', { name: 'Ja, löschen' }).click();
	await expect(toast(page, '„Gelöscht“ ist gelöscht.')).toBeVisible();
	expect(filesOf(owner)).toEqual([`${kept.imageId}-gross.webp`, `${kept.imageId}-klein.webp`]);

	await page.goto(`/spiele/${kept.game.id}`);
	await detail(page).getByRole('button', { name: 'Archivieren' }).click();
	await expect(toast(page, '„Archiviert“ ist jetzt im Archiv.')).toBeVisible();
	expect(filesOf(owner)).toHaveLength(2);
	expect((await page.request.get(`/spiele/${kept.game.id}/bild?v=${kept.imageId}`)).status()).toBe(200);
});

/** Beendet genau diese Sitzung auf dem Server; das Cookie bleibt im Browser. */
async function endSession(page: Page) {
	const token = (await page.context().cookies(app)).find(({ name }) => name === 'bs_session')!.value;
	const hash = createHash('sha256').update(token).digest('hex');
	expect(withDb((db) => db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hash).changes)).toBe(1);
}

test('läuft die Anmeldung beim Speichern ab, kommen die Eingaben zurück, das Bild nicht, und die Meldung sagt es', async ({ page }) => {
	const { key, user } = await account(page);
	await newLocation(key, 'Zuhause');
	await page.goto('/spiele/neu');
	await page.getByLabel('Titel').fill('Kaskadia');
	await chooser(page).setInputFiles(file('foto.jpg', 'image/jpeg', await photo()));
	await endSession(page);
	await page.getByRole('button', { name: 'Spiel hinzufügen' }).click();
	await expect(page).toHaveURL(new RegExp(`^${provider}/`));
	await signInAs(page.context(), user);
	await page.goto('/spiele/neu');
	await expect(page.getByText('Deine Eingaben sind noch da. Speichere sie noch einmal.')).toBeVisible();
	await expect(page.getByText('Das Bild bleibt nicht erhalten: Wähle es noch einmal.')).toBeVisible();
	await expect(page.getByLabel('Titel')).toHaveValue('Kaskadia');
	await expect(chooser(page)).toHaveValue('');
	// Ohne neue Wahl entsteht das Spiel ohne Bild; mit Wahl mit Bild.
	await chooser(page).setInputFiles(file('foto.jpg', 'image/jpeg', await photo()));
	await page.getByRole('button', { name: 'Spiel hinzufügen' }).click();
	await expect(toast(page, '„Kaskadia“ steht jetzt im Regal.')).toBeVisible();
	await expect(page.locator('a[id^=spiel-] img')).toHaveCount(1);
	expect((await restOk(key, 'GET', '/games')).games).toHaveLength(1);
});

test('ohne Bild sagt die Meldung nach der Anmeldung nichts vom Bild', async ({ page }) => {
	const { key, user } = await account(page);
	await newLocation(key, 'Zuhause');
	await page.goto('/spiele/neu');
	await page.getByLabel('Titel').fill('Kaskadia');
	await endSession(page);
	await page.getByRole('button', { name: 'Spiel hinzufügen' }).click();
	await expect(page).toHaveURL(new RegExp(`^${provider}/`));
	await signInAs(page.context(), user);
	await page.goto('/spiele/neu');
	await expect(page.getByText('Deine Eingaben sind noch da.')).toBeVisible();
	await expect(page.getByText('Das Bild bleibt nicht erhalten')).toHaveCount(0);
});

/** Öffnet die Seite, ohne dass ihr JavaScript läuft; `release` gibt es frei und wartet, bis die Seite bereit ist. */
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

test('ein früher Tipp auf „Spiel hinzufügen“ nimmt das schon gewählte Bild mit', async ({ page }) => {
	const { key } = await account(page);
	await newLocation(key, 'Zuhause');
	const { release } = await openWithoutScripts(page, '/spiele/neu');
	await page.getByLabel('Titel').fill('Azul');
	await chooser(page).setInputFiles(file('foto.jpg', 'image/jpeg', await photo()));
	await page.getByRole('button', { name: 'Spiel hinzufügen' }).click();
	await release();
	await expect(page).toHaveURL(/\/spiele\/\d+$/);
	await expect(toast(page, '„Azul“ steht jetzt im Regal.')).toBeVisible();
	await expect(page.locator('a[id^=spiel-] img')).toHaveCount(1);
	expect(await page.evaluate(() => (window as unknown as { sameDocument?: boolean }).sameDocument === true)).toBe(true);
});

test('bei 320 px passt das Formular mit Bild, die Tippflächen sind groß genug, und das Plakat bleibt in der Breite', async ({ page }) => {
	await page.setViewportSize({ width: 320, height: 568 });
	const { key } = await account(page);
	const { game } = await gameWithPicture(page, key, 'Ein Spiel mit einem ziemlich langen Titel für schmale Bildschirme');
	await page.goto(`/spiele/${game.id}/bearbeiten`);
	const scrolls = () => page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
	expect(await scrolls()).toBe(false);
	for (const name of ['Bild entfernen']) {
		const box = (await page.getByRole('button', { name }).boundingBox())!;
		expect(box.height).toBeGreaterThanOrEqual(44);
	}
	expect((await chooser(page).boundingBox())!.height).toBeGreaterThanOrEqual(44);
	await page.goto(`/spiele/${game.id}`);
	expect(await scrolls()).toBe(false);
	await page.goto('/spiele');
	expect(await scrolls()).toBe(false);
	await expect(page.locator(`#spiel-${game.id} img`)).toBeVisible();
});


/** Hält die Anfrage, die das Bild sendet, an, bis `release` aufgerufen wird; `held()` sagt, ob sie schon da ist. */
async function holdPictureRequest(page: Page) {
	let release!: () => void;
	const gate = new Promise<void>((resolve) => (release = resolve));
	let isHeld = false;
	await page.route(/\/spiele\/\d+\/bild$/, async (route) => {
		if (route.request().method() !== 'POST') return route.continue();
		isHeld = true;
		await gate;
		// Nach einem Neuladen gibt es die Anfrage nicht mehr.
		await route.continue().catch(() => {});
	});
	return { release, held: () => isHeld };
}

const drafts = (page: Page) =>
	page.evaluate(() => Object.keys(sessionStorage).filter((key) => key.startsWith('entwurf:')));

test('ein Neuladen, während das Bild unterwegs ist, bietet nicht an, das neue Spiel noch einmal zu speichern', async ({ page }) => {
	const { key } = await account(page);
	await newLocation(key, 'Zuhause');
	const request = await holdPictureRequest(page);
	await page.goto('/spiele/neu');
	await page.getByLabel('Titel').fill('Azul');
	await chooser(page).setInputFiles(file('foto.jpg', 'image/jpeg', await photo()));
	await page.getByRole('button', { name: 'Spiel hinzufügen' }).click();
	// Die Angaben sind gespeichert, das Bild ist noch nicht gesendet.
	await expect.poll(request.held).toBe(true);
	await expect.poll(async () => (await restOk(key, 'GET', '/games')).games.length).toBe(1);
	// Die Entwürfe sind schon weg.
	expect(await drafts(page)).toEqual([]);
	await page.reload();
	await expect(page.getByLabel('Titel')).toHaveValue('');
	await expect(page.getByText('Deine Eingaben sind noch da')).toHaveCount(0);
	request.release();
	expect((await restOk(key, 'GET', '/games')).games).toHaveLength(1);
});

test('während das Bild unterwegs ist, steht es da; wer dann die Seite verlässt, wird nicht zurückgeholt', async ({ page }) => {
	const { key } = await account(page);
	await newLocation(key, 'Zuhause');
	const request = await holdPictureRequest(page);
	await page.goto('/spiele/neu');
	await page.getByLabel('Titel').fill('Azul');
	await chooser(page).setInputFiles(file('foto.jpg', 'image/jpeg', await photo()));
	await page.getByRole('button', { name: 'Spiel hinzufügen' }).click();
	await expect(page.getByRole('status').filter({ hasText: 'Bild wird gesendet …' })).toBeVisible();
	await expect(page.getByRole('button', { name: 'Spiel hinzufügen' })).toBeDisabled();
	// Weg von der Seite, innerhalb der App.
	await page.getByRole('link', { name: 'Statistik' }).first().click();
	await expect(page).toHaveURL('/statistik');
	request.release();
	// Das Bild kommt trotzdem an, aber niemand wird zurück zu den Spielen geschickt, und es gibt keine Meldung.
	await expect.poll(async () => (await restOk(key, 'GET', '/games')).games[0].hasImage).toBe(true);
	await page.waitForTimeout(300);
	await expect(page).toHaveURL('/statistik');
	await expect(toast(page, 'steht jetzt im Regal')).toHaveCount(0);
});

test('beim Entfernen steht „Bild wird entfernt …“', async ({ page }) => {
	const { key } = await account(page);
	const { game } = await gameWithPicture(page, key);
	await page.goto(`/spiele/${game.id}/bearbeiten`);
	await page.getByRole('button', { name: 'Bild entfernen' }).click();
	let release!: () => void;
	const gate = new Promise<void>((resolve) => (release = resolve));
	await page.route(/\/spiele\/\d+\/bild$/, async (route) => {
		await gate;
		await route.continue();
	});
	await page.getByRole('button', { name: 'Speichern' }).click();
	await expect(page.getByRole('status').filter({ hasText: 'Bild wird entfernt …' })).toBeVisible();
	release();
	await expect(toast(page, 'Gespeichert.')).toBeVisible();
});

/**
 * Beendet die Sitzung, sobald die Anfrage mit dem Bild den Browser verlässt: Die Angaben sind schon gespeichert.
 * Der Rückgabewert schaltet das wieder ab.
 */
async function expireWhenPictureIsSent(page: Page) {
	const address = /\/spiele\/\d+\/bild$/;
	const handler = async (route: Route) => {
		if (route.request().method() === 'POST') await endSession(page);
		await route.continue();
	};
	await page.route(address, handler);
	return () => page.unroute(address, handler);
}

test('läuft die Anmeldung zwischen Angaben und Bild ab, erfährt man nach der Anmeldung, dass nur das Bild fehlt (neues Spiel)', async ({ page }) => {
	const { key, user } = await account(page);
	await newLocation(key, 'Zuhause');
	await page.goto('/spiele/neu');
	await page.getByLabel('Titel').fill('Kaskadia');
	await chooser(page).setInputFiles(file('foto.jpg', 'image/jpeg', await photo()));
	const stopExpiring = await expireWhenPictureIsSent(page);
	await page.getByRole('button', { name: 'Spiel hinzufügen' }).click();
	await expect(page).toHaveURL(new RegExp(`^${provider}/`));
	await stopExpiring();
	const games = (await restOk(key, 'GET', '/games')).games;
	expect(games).toMatchObject([{ title: 'Kaskadia', hasImage: false }]);

	await signInAs(page.context(), user);
	await page.goto(`/spiele/${games[0].id}/bearbeiten`);
	await expect(
		page.getByRole('status').filter({ hasText: `${SAVED}Deine Anmeldung war abgelaufen. Wähle das Bild noch einmal.` })
	).toBeVisible();
	// Der Hinweis erscheint einmal.
	await page.reload();
	await expect(page.getByText(SAVED)).toHaveCount(0);
	// Hier geht das Bild, ohne dass ein zweites Spiel entsteht.
	await chooser(page).setInputFiles(file('foto.jpg', 'image/jpeg', await photo()));
	await page.getByRole('button', { name: 'Speichern' }).click();
	await expect(toast(page, 'Gespeichert.')).toBeVisible();
	expect((await restOk(key, 'GET', '/games')).games).toMatchObject([{ title: 'Kaskadia', hasImage: true }]);
});

test('läuft die Anmeldung zwischen Angaben und Bild ab, erfährt man es auch beim Ändern eines Spiels', async ({ page }) => {
	const { key, user } = await account(page);
	const game = await newGame(key, await newLocation(key, 'Zuhause'), { title: 'Azul' });
	await page.goto(`/spiele/${game.id}/bearbeiten`);
	await page.getByLabel('Titel').fill('Azul (neu)');
	await chooser(page).setInputFiles(file('foto.jpg', 'image/jpeg', await photo()));
	await expireWhenPictureIsSent(page);
	await page.getByRole('button', { name: 'Speichern' }).click();
	await expect(page).toHaveURL(new RegExp(`^${provider}/`));
	// Die Angaben sind gespeichert, das Bild nicht.
	expect(await restOk(key, 'GET', `/games/${game.id}`)).toMatchObject({ title: 'Azul (neu)', hasImage: false });

	await signInAs(page.context(), user);
	await page.goto(`/spiele/${game.id}/bearbeiten`);
	await expect(
		page.getByRole('status').filter({ hasText: `${SAVED}Deine Anmeldung war abgelaufen. Wähle das Bild noch einmal.` })
	).toBeVisible();
	await expect(page.getByLabel('Titel')).toHaveValue('Azul (neu)');
});

test('ein Hinweis zum Bild erscheint in keinem anderen Konto', async ({ page }) => {
	const { key } = await account(page);
	await newLocation(key, 'Zuhause');
	await page.goto('/spiele/neu');
	await page.getByLabel('Titel').fill('Kaskadia');
	await chooser(page).setInputFiles(file('foto.jpg', 'image/jpeg', await photo()));
	await expireWhenPictureIsSent(page);
	await page.getByRole('button', { name: 'Spiel hinzufügen' }).click();
	await expect(page).toHaveURL(new RegExp(`^${provider}/`));
	const id = (await restOk(key, 'GET', '/games')).games[0].id;

	// Ein anderes Konto meldet sich im selben Tab an. Dieselbe Adresse gibt es für es nicht, und der Hinweis
	// des ersten Kontos ist beim nächsten Seitenaufbau weg.
	const other = unique('fremd').replace(' ', '-');
	await signInAs(page.context(), other);
	await newLocation(keyFor(other), 'Anderswo');
	await page.goto(`/spiele/${id}/bearbeiten`);
	await expect(page.getByText(SAVED)).toHaveCount(0);
	await page.goto('/spiele');
	await expect.poll(() => drafts(page)).toEqual([]);
});

test('meldet der Server, dass gerade zu viele Bilder warten, steht das beim Feld', async ({ page }) => {
	const { key } = await account(page);
	const game = await newGame(key, await newLocation(key));
	await page.route(/\/spiele\/\d+\/bild$/, (route) =>
		route.fulfill({
			status: 503,
			contentType: 'application/json',
			body: JSON.stringify({ message: 'Gerade werden viele Bilder verarbeitet. Versuch es in einer Minute noch einmal.' })
		})
	);
	await page.goto(`/spiele/${game.id}/bearbeiten`);
	await chooser(page).setInputFiles(file('foto.jpg', 'image/jpeg', await photo()));
	await page.getByRole('button', { name: 'Speichern' }).click();
	await expect(
		page.getByText(`${SAVED}Gerade werden viele Bilder verarbeitet. Versuch es in einer Minute noch einmal.`)
	).toBeVisible();
});

test('die Meldung zum Bild verschwindet, sobald man eine neue Datei wählt', async ({ page }) => {
	const { key } = await account(page);
	const game = await newGame(key, await newLocation(key));
	await page.goto(`/spiele/${game.id}/bearbeiten`);
	await chooser(page).setInputFiles(file('foto.heic', 'image/heic', heic));
	await page.getByRole('button', { name: 'Speichern' }).click();
	await expect(page.getByText(`${SAVED}${FORMAT}`)).toBeVisible();
	await chooser(page).setInputFiles(file('gut.jpg', 'image/jpeg', await picture('jpeg')));
	await expect(page.getByText(SAVED)).toHaveCount(0);
});

test('„Auswahl verwerfen“ nimmt auch den Hinweis zur fehlenden Vorschau weg', async ({ page }) => {
	const { key } = await account(page);
	const game = await newGame(key, await newLocation(key));
	await page.goto(`/spiele/${game.id}/bearbeiten`);
	await chooser(page).setInputFiles(file('foto.heic', 'image/heic', heic));
	await expect(page.getByText('lässt sich hier nicht als Vorschau zeigen')).toBeVisible();
	await page.getByRole('button', { name: 'Auswahl verwerfen' }).click();
	await expect(page.getByText('lässt sich hier nicht als Vorschau zeigen')).toHaveCount(0);
	await expect(chooser(page)).toBeFocused();
});

test('ein gespeichertes Bild, das nicht lädt, fällt in Sammlung und Spielseite auf das Plakat zurück und hat im Formular einen eigenen Text', async ({ page }) => {
	const { key } = await account(page);
	const { game } = await gameWithPicture(page, key, 'Azul');
	await page.route(/\/bild\?/, (route) => (route.request().method() === 'GET' ? route.abort() : route.continue()));
	await page.goto(`/spiele/${game.id}`);
	await expect(page.locator(`#spiel-${game.id} svg`)).toHaveCount(1);
	await expect(page.locator(`#spiel-${game.id} img`)).toHaveCount(0);
	await expect(detail(page).locator('svg')).toHaveCount(1);
	await expect(detail(page).locator('img')).toHaveCount(0);

	// Auch Kalender, Liste und Platz 1 fallen auf das Plakat zurück.
	await restOk(key, 'POST', '/plays', { gameId: game.id }, 201);
	for (const [path, count] of [['/tagebuch', 2], ['/statistik', 2]] as const) {
		await page.goto(path);
		await page.getByRole('main').getByRole('listitem').last().scrollIntoViewIfNeeded();
		await expect(page.getByRole('main').locator('svg')).toHaveCount(count);
		await expect(page.getByRole('main').locator('img')).toHaveCount(0);
	}

	await page.goto(`/spiele/${game.id}/bearbeiten`);
	await expect(
		page.getByText('Das gespeicherte Bild lässt sich gerade nicht laden. Du kannst ein neues wählen oder es entfernen.')
	).toBeVisible();
	await expect(page.getByRole('img', { name: 'Das jetzige Bild' })).toHaveCount(0);
	// Entfernen und Ersetzen gehen weiter.
	await expect(page.getByRole('button', { name: 'Bild entfernen' })).toBeVisible();
});

test('beim Abmelden bekommt der Browser die Anweisung, seinen Zwischenspeicher zu leeren', async ({ page }) => {
	await account(page);
	const reply = await page.request.post('/auth/logout', { headers: { origin: app }, maxRedirects: 0 });
	expect(reply.status()).toBe(303);
	expect(reply.headers()['clear-site-data']).toBe('"cache"');
});
