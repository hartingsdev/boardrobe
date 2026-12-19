import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { expect, test, type Page } from '../support/test';
import { app, keyFor, newGame, newLocation, provider, rest, restOk, signInAs, unique, withDb } from '../support/api';

async function account(page: Page) {
	const user = unique('mehr').replace(' ', '-');
	await signInAs(page.context(), user);
	return keyFor(user);
}

const toast = (page: Page, text: string) => page.getByRole('status').filter({ hasText: text });
const entry = (page: Page, name: string) => page.getByRole('main').getByRole('listitem').filter({ hasText: name });

test('„Mehr“ nennt alle Bereiche in fester Reihenfolge, jeder hat seine Seite', async ({ page }) => {
	const key = await account(page);
	const game = await newGame(key, await newLocation(key, 'Zuhause'), { title: 'Azul' });
	await page.goto('/mehr');
	const names = ['Spiel hinzufügen', 'Standorte', 'Mitspieler', 'Archivierte Spiele', 'Zugänge für KI und API', 'Daten exportieren', 'Abmelden'];
	const entries = page.getByRole('main').locator('li');
	await expect(entries.locator('b')).toHaveText(names);
	await expect(entries.nth(1)).toContainText('Zuhause ist der Hauptstandort');
	await expect(entries.nth(2)).toContainText('Noch niemand eingetragen');
	await expect(entries.nth(3)).toContainText('Keine');
	for (const name of names.slice(0, -1)) {
		await page.getByRole('main').getByRole('link', { name }).click();
		await expect(page.getByRole('heading', { level: 1 })).toHaveText(name);
		await page.goBack();
	}
	// Die Zeilen darunter sagen, was es gibt.
	await restOk(key, 'POST', '/plays', { gameId: game.id, newPlayers: ['Ben', 'Anna'] }, 201);
	await restOk(key, 'POST', `/games/${game.id}/archive`);
	await page.reload();
	await expect(entries.nth(2)).toContainText('Anna, Ben');
	for (const name of ['Cem', 'Dana', 'Eva']) await restOk(key, 'POST', '/players', { name }, 201);
	await page.reload();
	await expect(entries.nth(2)).toContainText('Anna, Ben, Cem und 2 weitere');
	await expect(entries.nth(3)).toContainText('1 Spiel');
});

test('Abmelden beendet die Sitzung und löscht Entwürfe', async ({ page }) => {
	await account(page);
	await page.goto('/mehr');
	await page.evaluate(() => sessionStorage.setItem('entwurf:partie', JSON.stringify({ account: 1, url: '/x', values: 'Notiz' })));
	await page.getByRole('button', { name: 'Abmelden' }).click();
	await expect(page).toHaveURL(new RegExp(`^${provider}/interaction/`));
	// Derselbe Tab auf derselben Herkunft sieht dieselbe Ablage.
	await page.goto('/healthz');
	expect(await page.evaluate(() => JSON.stringify({ ...sessionStorage }))).not.toContain('Notiz');
	expect((await page.context().cookies(app)).some(({ name }) => name === 'bs_session')).toBe(false);
});

test('Standorte: anlegen, umbenennen, Hauptstandort, löschen mit Begründung', async ({ page }) => {
	const key = await account(page);
	const home = await newLocation(key, 'Zuhause');
	await newGame(key, home, { title: 'Azul' });
	await page.goto('/mehr/standorte');
	await expect(entry(page, 'Zuhause')).toContainText('Hauptstandort, 1 Spiel');
	await page.getByRole('button', { name: 'Standort anlegen' }).click();
	const name = page.getByLabel('Neuer Standort');
	await expect(name).toHaveAccessibleDescription('Gib einen Namen ein.');
	await name.fill('zuhause');
	await page.getByRole('button', { name: 'Standort anlegen' }).click();
	await expect(name).toHaveAccessibleDescription('Es gibt schon einen Standort „zuhause“.');
	await name.fill('Keller');
	await name.press('Enter');
	await expect(toast(page, '„Keller“ ist angelegt.')).toBeVisible();
	await expect(name).toHaveValue('');
	await expect(entry(page, 'Keller')).toContainText('0 Spiele');

	await entry(page, 'Keller').getByRole('link').click();
	const sheet = page.getByRole('dialog', { name: 'Keller' });
	await sheet.getByLabel('Name').fill('Ferienhaus');
	await sheet.getByRole('button', { name: 'Speichern' }).click();
	await expect(toast(page, 'Gespeichert.')).toBeVisible();
	await expect(page.getByRole('dialog')).toHaveCount(0);
	await entry(page, 'Ferienhaus').getByRole('link').click();
	await page.getByRole('dialog').getByRole('button', { name: 'Als Hauptstandort festlegen' }).click();
	await expect(entry(page, 'Ferienhaus')).toContainText('Hauptstandort');
	await expect(entry(page, 'Zuhause')).not.toContainText('Hauptstandort');

	const remove = async (place: string) => {
		await entry(page, place).getByRole('link').click();
		await page.getByRole('dialog').getByRole('button', { name: 'Löschen' }).click();
		await page.getByRole('dialog').getByRole('button', { name: 'Ja, löschen' }).click();
	};
	await remove('Zuhause');
	await expect(page.getByRole('alert')).toHaveText('An diesem Standort stehen noch Spiele. Ziehe sie zuerst um.');
	await page.keyboard.press('Escape');
	await expect(page).toHaveURL('/mehr/standorte');
	await remove('Ferienhaus');
	await expect(toast(page, '„Ferienhaus“ ist gelöscht.')).toBeVisible();
	await expect(entry(page, 'Zuhause')).toContainText('Hauptstandort');
});

test('Mitspieler: anlegen, umbenennen, löschen nur ohne Partien', async ({ page }) => {
	const key = await account(page);
	const game = await newGame(key, await newLocation(key), { title: 'Azul' });
	await restOk(key, 'POST', '/plays', { gameId: game.id, newPlayers: ['Anna'] }, 201);
	await page.goto('/mehr/mitspieler');
	await page.getByLabel('Neuer Mitspieler').fill('Ben');
	await page.getByRole('button', { name: 'Mitspieler anlegen' }).click();
	await expect(toast(page, '„Ben“ ist angelegt.')).toBeVisible();
	await entry(page, 'Ben').getByRole('link').click();
	await page.getByRole('dialog').getByLabel('Name').fill('Benno');
	await page.getByRole('dialog').getByRole('button', { name: 'Speichern' }).click();
	await expect(entry(page, 'Benno')).toBeVisible();
	for (const [name, text] of [['Benno', null], ['Anna', 'Dieser Mitspieler hat Partien.']] as const) {
		await entry(page, name).getByRole('link').click();
		await page.getByRole('dialog').getByRole('button', { name: 'Löschen' }).click();
		await page.getByRole('dialog').getByRole('button', { name: 'Ja, löschen' }).click();
		if (text) await expect(page.getByRole('alert')).toContainText(text);
		else await expect(entry(page, name)).toHaveCount(0);
	}
	expect((await restOk(key, 'GET', '/players')).players.map((player: any) => player.name)).toEqual(['Anna']);
});

test('ein neuer Name übersteht eine abgelaufene Anmeldung', async ({ page }) => {
	await page.goto('/mehr/mitspieler');
	await page.getByRole('button', { name: 'anna' }).click();
	await page.getByLabel('Neuer Mitspieler').fill('Zoë');
	const token = (await page.context().cookies(app)).find(({ name }) => name === 'bs_session')!.value;
	const hash = createHash('sha256').update(token).digest('hex');
	withDb((db) => db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hash));
	await page.getByRole('button', { name: 'Mitspieler anlegen' }).click();
	await expect(page.getByText('Deine Eingaben sind noch da.')).toBeVisible();
	await expect(page).toHaveURL('/mehr/mitspieler');
	await expect(page.getByLabel('Neuer Mitspieler')).toHaveValue('Zoë');
});

test('Archiv: wiederherstellen fragt nur ohne Standort, löschen nur ohne Partien', async ({ page }) => {
	const key = await account(page);
	const home = await newLocation(key, 'Zuhause');
	const gone = await newLocation(key, 'Keller');
	const played = await newGame(key, home, { title: 'Azul' });
	const homeless = await newGame(key, gone, { title: 'Catan' });
	const unwanted = await newGame(key, home, { title: 'Risiko' });
	await restOk(key, 'POST', '/plays', { gameId: played.id }, 201);
	for (const { id } of [played, homeless, unwanted]) await restOk(key, 'POST', `/games/${id}/archive`);
	withDb((db) => {
		db.prepare('UPDATE games SET location_id = NULL WHERE id = ?').run(homeless.id);
		db.prepare('DELETE FROM locations WHERE id = ?').run(gone);
	});
	await page.goto('/mehr/archiv');
	await expect(entry(page, 'Azul')).toContainText('1-mal gespielt');
	await expect(entry(page, 'Azul').getByRole('button', { name: /Löschen/ })).toHaveCount(0);
	await expect(entry(page, 'Azul').getByRole('combobox')).toHaveCount(0);
	await entry(page, 'Azul').getByRole('button', { name: /Wiederherstellen/ }).click();
	await expect(toast(page, '„Azul“ steht wieder im Regal: Zuhause')).toBeVisible();
	await expect(entry(page, 'Azul')).toHaveCount(0);

	await entry(page, 'Catan').getByRole('button', { name: /Wiederherstellen/ }).click();
	const place = entry(page, 'Catan').getByRole('combobox');
	await expect(place).toHaveAccessibleDescription('Wähle einen Standort, an dem das Spiel wieder stehen soll.');
	await place.selectOption('Zuhause');
	await entry(page, 'Catan').getByRole('button', { name: /Wiederherstellen/ }).click();
	await expect(entry(page, 'Catan')).toHaveCount(0);

	await entry(page, 'Risiko').getByRole('button', { name: /Löschen/ }).click();
	await entry(page, 'Risiko').getByRole('button', { name: 'Ja, löschen' }).click();
	await expect(toast(page, '„Risiko“ ist gelöscht.')).toBeVisible();
	await expect(page.getByText('Das Archiv ist leer')).toBeVisible();
	const { games } = await restOk(key, 'GET', '/games');
	expect(games.map((game: any) => [game.title, game.locationId])).toEqual([['Azul', home], ['Catan', home]]);
});

test('ein Schlüssel erscheint genau einmal und endet mit dem Widerruf', async ({ page, context }) => {
	await account(page);
	await context.grantPermissions(['clipboard-read', 'clipboard-write']);
	const addresses: string[] = [];
	page.on('request', (request) => addresses.push(request.url()));
	await page.goto('/mehr/zugaenge');
	await expect(page.getByText(`${app}/mcp`, { exact: true })).toBeVisible();
	await page.getByRole('button', { name: 'Adresse kopieren' }).click();
	expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(`${app}/mcp`);

	await page.getByRole('button', { name: 'Schlüssel anlegen' }).click();
	await expect(page.getByLabel('Wofür ist der Schlüssel?')).toHaveAccessibleDescription(/Gib einen Namen ein\./);
	await page.getByLabel('Wofür ist der Schlüssel?').fill('Mein Skript');
	await page.getByRole('checkbox', { name: 'Darf nur lesen' }).check();
	await page.getByRole('button', { name: 'Schlüssel anlegen' }).click();
	const shown = page.getByText(/^bsp_[\w-]{43}$/);
	await expect(shown).toBeVisible();
	const secret = (await shown.textContent())!;
	await page.getByRole('button', { name: 'Schlüssel kopieren' }).click();
	expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(secret);
	await expect(entry(page, 'Mein Skript')).toContainText(/Nur lesen.*Noch nie benutzt/s);
	expect((await rest(secret, 'GET', '/games')).status).toBe(200);
	expect((await rest(secret, 'POST', '/players', { name: 'Anna' })).status).toBe(403);

	const stored = await page.evaluate(() => JSON.stringify([{ ...sessionStorage }, { ...localStorage }, history.state]));
	expect(stored).not.toContain(secret);
	expect(addresses.join()).not.toContain(secret);
	expect(await readFile('.e2e-data/server.log', 'utf8')).not.toContain(secret);
	await page.reload();
	await expect(entry(page, 'Mein Skript')).toContainText('Zuletzt benutzt');
	expect(await page.content()).not.toContain(secret);

	await entry(page, 'Mein Skript').getByRole('button', { name: /Widerrufen/ }).click();
	expect((await rest(secret, 'GET', '/games')).status).toBe(200);
	await entry(page, 'Mein Skript').getByRole('button', { name: 'Ja, widerrufen' }).click();
	await expect(toast(page, '„Mein Skript“ ist widerrufen.')).toBeVisible();
	await expect(entry(page, 'Mein Skript')).toHaveCount(0);
	expect((await rest(secret, 'GET', '/games')).status).toBe(401);
});

test('ohne die Anfrage im Hintergrund entsteht kein Schlüssel', async ({ page, browser }) => {
	await account(page);
	const cookies = await page.context().cookies();
	const count = () => withDb((db) => (db.prepare("SELECT COUNT(*) AS n FROM api_keys WHERE name = 'Verloren'").get() as { n: number }).n);
	const response = await page.request.post('/mehr/zugaenge?/anlegen', {
		headers: { origin: app, accept: 'text/html' },
		form: { name: 'Verloren' }
	});
	expect(response.status()).toBe(400);
	expect(await response.text()).not.toMatch(/bsp_/);
	expect(count()).toBe(0);

	// Bevor das JavaScript bereit ist, lässt sich das Formular nicht senden, auch nicht mit Enter.
	const context = await browser.newContext({ javaScriptEnabled: false });
	await context.addCookies(cookies);
	const bare = await context.newPage();
	const loaded = await bare.goto(`${app}/mehr/zugaenge`);
	expect(loaded!.headers()['cache-control']).toBe('private, no-store');
	await expect(bare.getByRole('button', { name: 'Schlüssel anlegen' })).toBeDisabled();
	await bare.getByLabel('Wofür ist der Schlüssel?').fill('Verloren');
	await bare.getByLabel('Wofür ist der Schlüssel?').press('Enter');
	await bare.reload();
	expect(count()).toBe(0);
	await context.close();
});

test('nach „Fertig“ geht es beim Namen weiter', async ({ page }) => {
	await account(page);
	await page.goto('/mehr/zugaenge');
	const name = page.getByLabel('Wofür ist der Schlüssel?');
	await name.fill('Skript');
	await page.getByRole('button', { name: 'Schlüssel anlegen' }).click();
	await page.getByRole('button', { name: 'Fertig' }).click();
	await expect(name).toBeFocused();
	await expect(page.getByText(/^bsp_/)).toHaveCount(0);
});

test('ein Kontowechsel in einem anderen Tab fällt beim nächsten Seitenwechsel auf', async ({ page }) => {
	const first = keyFor('wechsel-a');
	await newGame(first, await newLocation(first), { title: `Spiel von A ${process.pid}` });
	const second = keyFor('wechsel-b');
	await newGame(second, await newLocation(second), { title: `Spiel von B ${process.pid}` });
	const idOf = (title: string) =>
		withDb((db) => db.prepare('SELECT MAX(account_id) AS id FROM games WHERE title = ?').get(title) as { id: number }).id;
	await signInAs(page.context(), 'wechsel-a');
	await page.goto('/spiele');
	await expect(page.getByRole('link', { name: /Spiel von A/ })).toBeVisible();
	await signInAs(page.context(), 'wechsel-b');
	await page.getByRole('link', { name: 'Mehr' }).click();
	await page.getByRole('link', { name: 'Mitspieler' }).click();
	await page.getByLabel('Neuer Mitspieler').fill('Zoë');
	await page.context().clearCookies({ name: 'bs_session' });
	await page.route('**/auth/login**', (route) => route.fulfill({ status: 204 }));
	await page.getByRole('button', { name: 'Mitspieler anlegen' }).click();
	const stored = () => page.evaluate(() => Object.values({ ...sessionStorage }).find((text) => text.includes('Zoë')) ?? 'null');
	await expect.poll(async () => JSON.parse(await stored())?.account).toBe(idOf(`Spiel von B ${process.pid}`));
});

test('das Blatt zum Umbenennen fragt nur nach, wenn der Name geändert ist', async ({ page }) => {
	const key = await account(page);
	await newLocation(key, 'Zuhause');
	await newLocation(key, 'Keller');
	await page.goto('/mehr/standorte');
	const sheet = page.getByRole('dialog', { name: 'Keller' });
	const question = page.getByRole('dialog', { name: 'Eingaben verwerfen?' });

	// Ohne Änderung schließt es sofort, auch wenn man hineingeschrieben und alles zurückgesetzt hat.
	await entry(page, 'Keller').getByRole('link').click();
	await expect(sheet).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(page.getByRole('dialog')).toHaveCount(0);
	await entry(page, 'Keller').getByRole('link').click();
	await expect(sheet).toBeVisible();
	await sheet.getByLabel('Name').fill('Kellerx');
	await sheet.getByLabel('Name').fill('Keller');
	await sheet.getByRole('button', { name: 'Schließen' }).click();
	await expect(page.getByRole('dialog')).toHaveCount(0);

	// Mit geänderter Eingabe fragt es; „Weiter bearbeiten“ lässt alles, wie es ist.
	await entry(page, 'Keller').getByRole('link').click();
	await expect(sheet).toBeVisible();
	await sheet.getByLabel('Name').fill('Ferienhaus');
	await page.keyboard.press('Escape');
	await expect(question).toBeVisible();
	await question.getByRole('button', { name: 'Weiter bearbeiten' }).click();
	await expect(question).toHaveCount(0);
	await expect(sheet.getByLabel('Name')).toHaveValue('Ferienhaus');

	// „Verwerfen“ schließt, ohne zu speichern.
	await sheet.getByRole('button', { name: 'Schließen' }).click();
	await question.getByRole('button', { name: 'Verwerfen' }).click();
	await expect(page.getByRole('dialog')).toHaveCount(0);
	await expect(page).toHaveURL('/mehr/standorte');
	await expect(entry(page, 'Keller')).toHaveCount(1);
	await expect(entry(page, 'Ferienhaus')).toHaveCount(0);

	// Nach dem Speichern schließt es ohne Frage, ebenso nach dem Löschen mit geändertem Namen.
	await entry(page, 'Keller').getByRole('link').click();
	await expect(sheet).toBeVisible();
	await sheet.getByLabel('Name').fill('Ferienhaus');
	await sheet.getByRole('button', { name: 'Speichern' }).click();
	await expect(toast(page, 'Gespeichert.')).toBeVisible();
	await expect(page.getByRole('dialog')).toHaveCount(0);
	await entry(page, 'Ferienhaus').getByRole('link').click();
	const renamed = page.getByRole('dialog', { name: 'Ferienhaus' });
	await expect(renamed).toBeVisible();
	await renamed.getByLabel('Name').fill('Wird gelöscht');
	await renamed.getByRole('button', { name: 'Löschen' }).click();
	await renamed.getByRole('button', { name: 'Ja, löschen' }).click();
	await expect(toast(page, '„Ferienhaus“ ist gelöscht.')).toBeVisible();
	await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('„Als Hauptstandort festlegen“ mit geändertem Namen fragt vor dem Verwerfen, wie das Schließen', async ({ page }) => {
	const key = await account(page);
	await newLocation(key, 'Zuhause');
	await newLocation(key, 'Keller');
	await page.goto('/mehr/standorte');
	const sheet = page.getByRole('dialog', { name: 'Keller' });
	const question = page.getByRole('dialog', { name: 'Eingaben verwerfen?' });
	const locations = async () => (await restOk(key, 'GET', '/locations')).locations as { name: string; isMain: boolean }[];

	await entry(page, 'Keller').getByRole('link').click();
	await expect(sheet).toBeVisible();
	await sheet.getByLabel('Name').fill('Ferienhaus');
	await sheet.getByRole('button', { name: 'Als Hauptstandort festlegen' }).click();
	// Der Name ginge mit dem Blatt verloren: Es fragt, statt ihn stillschweigend zu verwerfen.
	await expect(question).toBeVisible();
	await expect(toast(page, '„Keller“ ist jetzt der Hauptstandort.')).toBeVisible();
	expect(await locations()).toEqual([{ id: expect.any(Number), name: 'Zuhause', isMain: false, gameCount: 0 }, { id: expect.any(Number), name: 'Keller', isMain: true, gameCount: 0 }]);
	await question.getByRole('button', { name: 'Weiter bearbeiten' }).click();
	await expect(sheet.getByLabel('Name')).toHaveValue('Ferienhaus');
	// Gespeichert ist er nicht; „Verwerfen“ schließt das Blatt, und der Name bleibt der alte.
	await sheet.getByRole('button', { name: 'Schließen', exact: true }).click();
	await question.getByRole('button', { name: 'Verwerfen' }).click();
	await expect(page.getByRole('dialog')).toHaveCount(0);
	await expect(entry(page, 'Keller')).toContainText('Hauptstandort');
	await expect(entry(page, 'Ferienhaus')).toHaveCount(0);

	// Ohne Änderung des Namens schließt es wie bisher sofort.
	await entry(page, 'Zuhause').getByRole('link').click();
	const home = page.getByRole('dialog', { name: 'Zuhause' });
	await expect(home).toBeVisible();
	await home.getByRole('button', { name: 'Als Hauptstandort festlegen' }).click();
	await expect(toast(page, '„Zuhause“ ist jetzt der Hauptstandort.')).toBeVisible();
	await expect(page.getByRole('dialog')).toHaveCount(0);
	expect((await locations()).find(({ isMain }) => isMain)?.name).toBe('Zuhause');
});

test('Export lädt die eigenen Daten als Datei', async ({ page }) => {
	const foreign = keyFor('mehr-fremd');
	await newGame(foreign, await newLocation(foreign, 'Geheimort'), { title: 'Geheimspiel' });
	const key = await account(page);
	const game = await newGame(key, await newLocation(key, 'Zuhause'), { title: 'Azul' });
	await restOk(key, 'POST', '/plays', { gameId: game.id, newPlayers: ['Anna'] }, 201);
	await page.goto('/mehr/export');
	const [download] = await Promise.all([
		page.waitForEvent('download'),
		page.getByRole('link', { name: 'Datei herunterladen' }).click()
	]);
	const today = new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Berlin' });
	expect(download.suggestedFilename()).toBe(`brettspiele-${today}.json`);
	const text = await readFile(await download.path(), 'utf8');
	expect(JSON.parse(text)).toMatchObject({
		version: 1,
		locations: [{ name: 'Zuhause' }],
		players: [{ name: 'Anna' }],
		games: [{ title: 'Azul' }],
		plays: [{ game: { title: 'Azul' } }]
	});
	expect(text).not.toMatch(/Geheim|bsp_|Browsertest/);
	const response = await page.request.get('/mehr/export/datei');
	expect(response.headers()['cache-control']).toBe('private, no-store');
	await page.context().clearCookies();
	const anonymous = await page.request.get('/mehr/export/datei', { maxRedirects: 0 });
	expect(anonymous.status()).toBe(303);
});

test('Fremdes lässt sich unter „Mehr“ nicht ändern', async ({ page }) => {
	const foreign = keyFor('mehr-fremd-2');
	const place = await newLocation(foreign, 'Geheimort');
	const player = (await restOk(foreign, 'POST', '/players', { name: 'Geheimperson' }, 201)).id;
	const game = await newGame(foreign, place, { title: 'Geheimspiel' });
	await restOk(foreign, 'POST', `/games/${game.id}/archive`);
	const foreignKey = withDb((db) => db.prepare('SELECT MAX(id) AS id FROM api_keys WHERE account_id = (SELECT account_id FROM locations WHERE id = ?)').get(place) as { id: number }).id;
	const key = await account(page);
	await newLocation(key, 'Zuhause');
	const send = async (path: string, form: Record<string, string>) =>
		(await page.request.post(path, { headers: { origin: app }, form, maxRedirects: 0 })).status();
	for (const action of ['umbenennen', 'hauptstandort', 'loeschen']) {
		expect(await send(`/mehr/standorte?/${action}`, { id: String(place), name: 'X' }), action).toBe(404);
	}
	for (const action of ['umbenennen', 'loeschen']) {
		expect(await send(`/mehr/mitspieler?/${action}`, { id: String(player), name: 'X' }), action).toBe(404);
	}
	for (const action of ['wiederherstellen', 'loeschen']) {
		expect(await send(`/mehr/archiv?/${action}`, { id: String(game.id) }), action).toBe(404);
	}
	expect(await send('/mehr/zugaenge?/widerrufen', { id: String(foreignKey) })).toBe(404);
	expect((await restOk(foreign, 'GET', '/locations')).locations).toMatchObject([{ name: 'Geheimort' }]);
	expect((await restOk(foreign, 'GET', `/games/${game.id}`)).archivedAt).not.toBeNull();
});

test('bei 320 px passt alles, und jede Tippfläche ist 44 px hoch', async ({ page }) => {
	const key = await account(page);
	const place = await newLocation(key, 'Ferienwohnung-an-der-Ostseeküste-bei-Kühlungsborn');
	const game = await newGame(key, place, { title: 'Donaudampfschifffahrtsgesellschaftskapitänspatent' });
	await newGame(key, place, { title: 'Donaudampfschifffahrtsgesellschaftskapitänsmütze' });
	await restOk(key, 'POST', '/plays', { gameId: game.id, newPlayers: ['Maximiliane-Theodora-Wilhelmine-von-Hohenlohe'] }, 201);
	await page.setViewportSize({ width: 320, height: 640 });
	for (const path of ['/statistik', '/mehr', '/mehr/standorte', '/mehr/mitspieler', '/mehr/archiv', '/mehr/zugaenge', '/mehr/export']) {
		if (path === '/mehr/archiv') await restOk(key, 'POST', `/games/${game.id}/archive`);
		await page.goto(path);
		const problems = await page.evaluate(() => {
			const found: string[] = [];
			const root = document.documentElement;
			if (root.scrollWidth > root.clientWidth) found.push(`Überlauf ${root.scrollWidth}`);
			for (const node of document.querySelectorAll<HTMLElement>('main a, main button, main label:has(input)')) {
				if (node.getBoundingClientRect().height < 43.9) found.push(node.outerHTML.slice(0, 80));
			}
			return found;
		});
		expect(problems, path).toEqual([]);
	}
});
