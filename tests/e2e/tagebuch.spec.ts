import { createHash } from 'node:crypto';
import { expect, test, type Page } from '../support/test';
import { createKey } from '../../src/lib/server/auth/keys';
import { accountFor } from '../../src/lib/server/auth/session';
import { app, keyFor, newGame, newLocation, provider, restOk, signInAs, unique, withDb } from '../support/api';

// Jeder Test hat ein eigenes Konto; nur die Tests zur Anmeldung brauchen die Nutzer des Testdienstes.
async function account(page: Page) {
	const user = unique('tagebuch').replace(' ', '-');
	await signInAs(page.context(), user);
	return keyFor(user);
}

const phone = { width: 390, height: 800 };
const sheet = (page: Page, name = 'Partie eintragen') => page.getByRole('dialog', { name });
const save = (page: Page) => sheet(page).getByRole('button', { name: 'Partie eintragen' });
const toast = (page: Page, text: string) => page.getByRole('status').filter({ hasText: text });
const person = (page: Page, name: string) => page.getByRole('dialog').getByRole('button', { name, exact: true });
const berlin = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Europe/Berlin' });
const plays = async (key: string) => (await restOk(key, 'GET', '/plays')).plays;

test('drei Tipps von der Spieleansicht: heute, Standort des Spiels, zurück zu den Details', async ({ page }) => {
	await page.setViewportSize(phone);
	const key = await account(page);
	await newLocation(key, 'Zuhause');
	const away = await newLocation(key, 'Ferienhaus');
	const game = await newGame(key, away, { title: 'Azul', maxMinutes: 45 });
	await page.goto('/spiele?zeit=60');
	await page.getByRole('link', { name: /Azul/ }).click();
	await sheet(page, 'Azul').getByRole('link', { name: 'Partie eintragen' }).click();
	await expect(sheet(page).getByLabel('Spiel', { exact: true })).toHaveValue(String(game.id));
	// Der Knopf ist ohne Rollen erreichbar, sonst wären es mehr als drei Tipps.
	await page.setViewportSize({ width: 320, height: 568 });
	await expect(save(page)).toBeInViewport({ ratio: 1 });
	await save(page).click();
	await expect(toast(page, 'Partie eingetragen')).toBeVisible();
	await expect(page).toHaveURL(`/spiele/${game.id}?zeit=60`);
	await expect(sheet(page, 'Azul')).toContainText('1-mal, Platz 1 von 1');
	expect(await plays(key)).toMatchObject([
		{ game: { id: game.id }, playedOn: berlin(), locationName: 'Ferienhaus', players: [], note: null }
	]);
});

test('zwei schnelle Klicks ergeben eine Partie', async ({ page }) => {
	const key = await account(page);
	const game = await newGame(key, await newLocation(key), { title: 'Azul' });
	await page.goto(`/tagebuch/neu?spiel=${game.id}`);
	await save(page).dblclick();
	await expect(toast(page, 'Partie eingetragen')).toBeVisible();
	expect(await plays(key)).toHaveLength(1);
});

test('ohne Spiel sagt das Formular, was fehlt; der Standort folgt dem Spiel bis zur eigenen Wahl', async ({ page }) => {
	const key = await account(page);
	const home = await newLocation(key, 'Zuhause');
	const away = await newLocation(key, 'Ferienhaus');
	await newGame(key, home, { title: 'Azul' });
	await newGame(key, away, { title: 'Catan' });
	await page.goto('/tagebuch');
	await page.getByRole('link', { name: 'Partie eintragen' }).first().click();
	await save(page).click();
	const game = sheet(page).getByLabel('Spiel', { exact: true });
	await expect(game).toHaveAccessibleDescription('Wähle ein Spiel.');
	await expect(game).toBeFocused();
	const place = sheet(page).getByLabel('Standort');
	await game.selectOption('Catan');
	await expect(place).toHaveValue(String(away));
	await game.selectOption('Azul');
	await expect(place).toHaveValue(String(home));
	await place.selectOption('Ohne Standort');
	await game.selectOption('Catan');
	await expect(place).toHaveValue('');
	await save(page).click();
	await expect(page).toHaveURL('/tagebuch');
	expect(await plays(key)).toMatchObject([{ game: { title: 'Catan' }, locationName: null }]);
});

test('Mitspieler: zuletzt dabei zuerst, neue lassen sich anlegen und sind ausgewählt', async ({ page }) => {
	const key = await account(page);
	const game = await newGame(key, await newLocation(key), { title: 'Azul' });
	for (const name of ['Anna', 'Ben']) await restOk(key, 'POST', '/players', { name }, 201);
	await restOk(key, 'POST', '/plays', { gameId: game.id, playedOn: '2026-11-01', newPlayers: ['Cem'] }, 201);
	await page.goto(`/tagebuch/neu?spiel=${game.id}`);
	const group = sheet(page).getByRole('group', { name: 'Wer war dabei?' });
	await expect(group.locator('[aria-pressed]')).toHaveText(['Cem', 'Anna', 'Ben']);

	const field = group.getByLabel('Neuer Mitspieler');
	await field.fill('Eva');
	await group.getByRole('button', { name: 'Hinzufügen' }).click();
	await expect(person(page, 'Eva')).toHaveAttribute('aria-pressed', 'true');
	await expect(field).toHaveValue('');
	// Enter legt an, statt das Formular zu senden; ein bekannter Name wird nur ausgewählt.
	await field.fill('anna');
	await field.press('Enter');
	await expect(person(page, 'Anna')).toHaveAttribute('aria-pressed', 'true');
	await expect(sheet(page)).toBeVisible();
	// Auch ein Name, der noch im Feld steht, zählt.
	await field.fill('Finn');
	await save(page).click();
	await expect(toast(page, 'Partie eingetragen')).toBeVisible();
	const names = (await plays(key))[0].players.map((player: { name: string }) => player.name);
	expect(names).toEqual(['Anna', 'Eva', 'Finn']);
});

/** Meldet über den Testdienst an. Die Cookies des Dienstes bleiben, er erkennt die Person wieder. */
async function signInAtProvider(page: Page, user: string) {
	await expect(page).toHaveURL(new RegExp(`^${provider}/interaction/`));
	await page.getByRole('button', { name: user }).click();
	await expect(page).toHaveURL(new RegExp(`^${app}/`));
}
const keyOf = (user: string) => withDb((db) => createKey(db, accountFor(db, provider, user), 'Browsertest', false).secret);

/** Beendet genau diese Sitzung auf dem Server; das Cookie bleibt im Browser. */
async function endSession(page: Page) {
	const token = (await page.context().cookies(app)).find(({ name }) => name === 'bs_session')!.value;
	const hash = createHash('sha256').update(token).digest('hex');
	expect(withDb((db) => db.prepare('DELETE FROM sessions WHERE token_hash = ?').run(hash).changes)).toBe(1);
}

test('abgelaufene Anmeldung: nach der Anmeldung ist alles wieder da und wird einmal gespeichert', async ({ page }) => {
	const key = keyOf('anna');
	const game = await newGame(key, await newLocation(key, `Ort ${process.pid}-a`), { title: 'Azul' });
	const player = `Cem ${process.pid}`;
	await restOk(key, 'POST', '/players', { name: player }, 201);
	await page.goto(`/tagebuch/neu?spiel=${game.id}`);
	await signInAtProvider(page, 'anna');
	await sheet(page).getByLabel('Datum').fill('2026-11-30');
	await person(page, player).click();
	await sheet(page).getByLabel('Neuer Mitspieler').fill('Eva');
	await sheet(page).getByRole('button', { name: 'Hinzufügen' }).click();
	await sheet(page).getByLabel('Notiz').fill('Knappes Ende');
	const requestId = await page.locator('input[name=requestId]').inputValue();
	expect(requestId.length).toBeGreaterThan(8);
	await endSession(page);
	const addresses: string[] = [];
	page.on('request', (request) => addresses.push(request.url()));
	await save(page).click();

	await expect(page.getByText('Deine Eingaben sind noch da. Speichere sie noch einmal.')).toBeVisible();
	await expect(page).toHaveURL(`/tagebuch/neu?spiel=${game.id}`);
	await expect(sheet(page).getByLabel('Datum')).toHaveValue('2026-11-30');
	await expect(person(page, player)).toHaveAttribute('aria-pressed', 'true');
	await expect(person(page, 'Eva')).toHaveAttribute('aria-pressed', 'true');
	await expect(sheet(page).getByLabel('Notiz')).toHaveValue('Knappes Ende');
	await expect(page.locator('input[name=requestId]')).toHaveValue(requestId);
	expect(addresses.join()).not.toContain('Knappes');
	await save(page).click();
	await expect(toast(page, 'Partie eingetragen')).toBeVisible();
	expect((await restOk(key, 'GET', `/plays?gameId=${game.id}`)).plays).toMatchObject([
		{ playedOn: '2026-11-30', note: 'Knappes Ende' }
	]);
	// Danach ist der Entwurf weg.
	await page.goto(`/tagebuch/neu?spiel=${game.id}`);
	await expect(sheet(page).getByLabel('Notiz')).toHaveValue('');
});

test('ein Entwurf erscheint nie in einem anderen Konto', async ({ page }) => {
	await page.goto('/spiele');
	await signInAtProvider(page, 'anna');
	const key = keyOf('anna');
	await newLocation(key, `Ort ${process.pid}-b`);
	await newLocation(keyOf('ben'), `Ort ${process.pid}-b`);
	await page.goto('/spiele/neu');
	await page.getByLabel('Titel').fill('Geheimes Geschenk');
	await endSession(page);
	// Der Dienst soll nach der Person fragen.
	await page.context().clearCookies();
	await page.getByRole('button', { name: 'Spiel hinzufügen' }).click();
	await signInAtProvider(page, 'ben');
	await expect(page).toHaveURL('/spiele/neu');
	await expect(page.getByLabel('Titel')).toHaveValue('');
	await expect.poll(() => page.evaluate(() => JSON.stringify(sessionStorage))).not.toContain('Geschenk');
});

test('das Formular für Spiele übersteht eine abgelaufene Anmeldung ebenso', async ({ page }) => {
	const key = keyOf('anna');
	await newLocation(key, `Ort ${process.pid}-c`);
	await page.goto('/spiele/neu');
	await signInAtProvider(page, 'anna');
	await page.getByLabel('Titel').fill('Kaskadia');
	await page.getByLabel('Notiz').fill('Geliehen');
	await endSession(page);
	await page.getByRole('button', { name: 'Spiel hinzufügen' }).click();
	await expect(page.getByText('Deine Eingaben sind noch da.')).toBeVisible();
	await expect(page.getByLabel('Titel')).toHaveValue('Kaskadia');
	await expect(page.getByLabel('Notiz')).toHaveValue('Geliehen');
	// Abbrechen verwirft den Entwurf.
	await page.getByRole('link', { name: 'Abbrechen' }).click();
	await expect(page).toHaveURL('/spiele');
	await page.goto('/spiele/neu');
	await expect(page.getByLabel('Titel')).toHaveValue('');
});

test('auch der erste Standort übersteht eine abgelaufene Anmeldung', async ({ page }) => {
	const user = unique('tagebuch').replace(' ', '-');
	await signInAs(page.context(), user);
	await page.goto('/spiele');
	await page.getByLabel('Name des Standorts').fill('Zuhause');
	await endSession(page);
	const login = page.waitForRequest((request) => request.url().startsWith(`${app}/auth/login`));
	await page.getByRole('button', { name: 'Standort anlegen' }).click();
	expect((await login).url()).toBe(`${app}/auth/login?next=%2Fspiele`);
	// Dasselbe Konto meldet sich wieder an.
	await expect(page).toHaveURL(new RegExp(`^${provider}/`));
	await signInAs(page.context(), user);
	await page.goto('/spiele');
	await expect(page.getByLabel('Name des Standorts')).toHaveValue('Zuhause');
});

/** Lässt die nächste gespeicherte Antwort verloren gehen: Der Server speichert, der Browser erfährt es nicht. */
async function loseResponse(page: Page) {
	let lost = false;
	await page.route('**/tagebuch/neu**', async (route) => {
		if (route.request().method() !== 'POST' || lost) return route.continue();
		lost = true;
		await route.fetch({ maxRedirects: 0 });
		await route.abort();
	});
}

test('geht die Antwort verloren, entsteht beim Wiederholen keine zweite Partie', async ({ page }) => {
	const key = await account(page);
	const game = await newGame(key, await newLocation(key), { title: 'Azul' });
	await page.goto(`/tagebuch/neu?spiel=${game.id}`);
	await loseResponse(page);
	await save(page).click();
	await expect(sheet(page).getByRole('alert')).toContainText('Deine Eingaben sind noch da');
	// Auch nach Neuladen bleibt es dieselbe Partie.
	await page.reload();
	await expect(page.getByText('Deine Eingaben sind noch da.')).toBeVisible();
	await save(page).click();
	await expect(toast(page, 'Partie eingetragen')).toBeVisible();
	expect(await plays(key)).toHaveLength(1);
});

test('eine Änderung nach verlorener Antwort führt zur gespeicherten Partie', async ({ page }) => {
	const key = await account(page);
	const place = 'Ferienhaus';
	const game = await newGame(key, await newLocation(key, place), { title: 'Azul' });
	await page.goto(`/tagebuch/neu?spiel=${game.id}`);
	await loseResponse(page);
	await sheet(page).getByLabel('Notiz').fill('Erste Fassung');
	await save(page).click();
	await expect(sheet(page).getByRole('alert')).toBeVisible();
	await sheet(page).getByLabel('Notiz').fill('Zweite Fassung');
	await sheet(page).getByLabel('Neuer Mitspieler').fill('Eva');
	await save(page).click();
	const edit = sheet(page, 'Partie bearbeiten');
	await expect(edit.getByText('Diese Partie war schon gespeichert')).toBeVisible();
	// Die neuen Angaben stehen schon da, auch nach Neuladen; Speichern übernimmt sie.
	await expect(edit.getByLabel('Notiz')).toHaveValue('Zweite Fassung');
	await expect(edit.getByLabel('Standort').locator('option:checked')).toHaveText(place);
	await expect(toast(page, 'Partie eingetragen')).toHaveCount(0);
	expect(await plays(key)).toMatchObject([{ note: 'Erste Fassung' }]);
	await page.reload();
	await expect(edit.getByLabel('Notiz')).toHaveValue('Zweite Fassung');
	await edit.getByRole('button', { name: 'Speichern' }).click();
	await expect(page).toHaveURL(`/spiele/${game.id}`);
	expect(await plays(key)).toMatchObject([{ note: 'Zweite Fassung', locationName: place, players: [{ name: 'Eva' }] }]);
});

test('Schließen mit Eingaben fragt nach, ohne Eingaben nicht', async ({ page }) => {
	const key = await account(page);
	const game = await newGame(key, await newLocation(key), { title: 'Azul' });
	const play = await restOk(key, 'POST', '/plays', { gameId: game.id, playedOn: '2026-12-01' }, 201);
	const question = sheet(page, 'Eingaben verwerfen?');
	await page.setViewportSize(phone);
	for (const path of ['/tagebuch/neu', `/tagebuch/${play.id}`]) {
		await page.goto(path);
		const form = sheet(page, path.endsWith('neu') ? 'Partie eintragen' : 'Partie bearbeiten');
		await form.getByLabel('Notiz').fill('Wichtig');
		const ways = [
			() => page.keyboard.press('Escape'),
			() => page.mouse.click(195, 10),
			() => form.getByRole('button', { name: 'Schließen' }).click()
		];
		for (const way of ways) {
			await way();
			await expect(question).toBeVisible();
			await question.getByRole('button', { name: 'Weiter bearbeiten' }).click();
			await expect(question).toHaveCount(0);
			await expect(form.getByLabel('Notiz')).toHaveValue('Wichtig');
		}
		// Mehrmals Escape hintereinander darf das Blatt nicht am Nachfragen vorbei schließen.
		for (let i = 0; i < 5; i++) await page.keyboard.press('Escape');
		await page.waitForTimeout(200);
		await expect(page).toHaveURL(path);
		expect(await page.locator('dialog:modal').count()).toBeGreaterThan(0);
		// Escape auf der Frage führt zurück ins Formular; von dort fragt es wieder.
		if (await question.isVisible()) await page.keyboard.press('Escape');
		await expect(question).toHaveCount(0);
		await expect(form.getByLabel('Notiz')).toHaveValue('Wichtig');
		await page.keyboard.press('Escape');
		await question.getByRole('button', { name: 'Verwerfen' }).click();
		await expect(page).toHaveURL('/tagebuch');
		await expect(page.getByRole('dialog')).toHaveCount(0);
	}
	await page.goto('/tagebuch/neu');
	await sheet(page).getByLabel('Notiz').fill('x');
	await sheet(page).getByLabel('Notiz').fill('');
	await page.keyboard.press('Escape');
	await expect(page).toHaveURL('/tagebuch');
	await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('Einträge stehen nach Monat, lassen sich ändern und nach Rückfrage löschen', async ({ page }) => {
	const key = await account(page);
	const home = await newLocation(key, 'Zuhause');
	const azul = await newGame(key, home, { title: 'Azul' });
	const catan = await newGame(key, home, { title: 'Catan' });
	const enter = (gameId: number, playedOn: string, extra = {}) =>
		restOk(key, 'POST', '/plays', { gameId, playedOn, ...extra }, 201);
	await enter(azul.id, '2026-11-29');
	await enter(catan.id, '2026-12-14', { newPlayers: ['Anna', 'Ben'], note: 'Knapp' });
	await enter(azul.id, '2026-12-06');
	await page.goto('/tagebuch');
	const months = page.getByRole('main').getByRole('heading', { level: 2 });
	await expect(months).toHaveText(['Dezember 2026', 'November 2026']);
	const december = page.getByRole('list', { name: 'Dezember 2026' }).getByRole('listitem');
	await expect(december).toHaveCount(2);
	await expect(december.first()).toContainText(/Catan.*Mo, 14\. Dezember, Zuhause.*mit Anna, Ben.*Knapp/s);
	await expect(december.last()).toContainText('So, 6. Dezember, Zuhause');

	await december.first().getByRole('link').click();
	const edit = sheet(page, 'Partie bearbeiten');
	await expect(person(page, 'Anna')).toHaveAttribute('aria-pressed', 'true');
	await person(page, 'Anna').click();
	await edit.getByLabel('Datum').fill('2026-11-30');
	await edit.getByRole('button', { name: 'Speichern' }).click();
	await expect(toast(page, 'Gespeichert.')).toBeVisible();
	await expect(page).toHaveURL('/tagebuch');
	const november = page.getByRole('list', { name: 'November 2026' }).getByRole('listitem');
	await expect(november.first()).toContainText(/Catan.*Mo, 30\. November, Zuhause.*mit Ben/s);

	await november.first().getByRole('link').click();
	await edit.getByRole('button', { name: 'Löschen' }).click();
	await expect(edit.getByText('Partie löschen?')).toBeVisible();
	await edit.getByRole('button', { name: 'Abbrechen' }).last().click();
	await expect(edit.getByRole('button', { name: 'Löschen' })).toBeFocused();
	await edit.getByRole('button', { name: 'Löschen' }).click();
	await edit.getByRole('button', { name: 'Ja, löschen' }).click();
	await expect(toast(page, 'Partie gelöscht.')).toBeVisible();
	await expect(november).toHaveCount(1);
	expect(await plays(key)).toHaveLength(2);
});

test('der Kalender zeigt je Tag das Plakat der neuesten Partie und umrandet heute', async ({ page }) => {
	const key = await account(page);
	const home = await newLocation(key, 'Zuhause');
	const azul = await newGame(key, home, { title: 'Azul', motif: 'fliesen' });
	const gone = await newGame(key, home, { title: 'Catan', motif: 'insel' });
	const enter = (gameId: number, playedOn: string) => restOk(key, 'POST', '/plays', { gameId, playedOn }, 201);
	// Derselbe Tag zweimal: Später eingetragen heißt neuer. Februar im Schaltjahr.
	await enter(azul.id, '2024-02-29');
	await enter(gone.id, '2024-02-29');
	await enter(azul.id, '2024-02-01');
	await enter(azul.id, berlin());
	await restOk(key, 'POST', `/games/${gone.id}/archive`);
	await page.goto('/tagebuch');

	const month = page.locator('section', { has: page.getByRole('heading', { name: 'Februar 2024' }) });
	await expect(month.getByText('3 Partien')).toBeVisible();
	const calendar = month.getByTestId('kalender');
	// Die Liste daneben sagt alles; Vorleseprogramme bekommen den Kalender nicht.
	await expect(calendar).toHaveAttribute('aria-hidden', 'true');
	await expect(calendar.locator('a, button')).toHaveCount(0);
	// Erst die Wochentage, dann drei leere Plätze: Der 1. Februar 2024 war ein Donnerstag.
	const texts = (await calendar.locator(':scope > *').allTextContents()).map((text) => text.trim());
	expect(texts.slice(0, 12)).toEqual(['Mo', 'Di', 'Mi', 'Do', 'Fr', 'Sa', 'So', '', '', '', '', '2']);
	expect(texts).toHaveLength(7 + 3 + 29);
	const look = (item: ReturnType<Page['locator']>) => item.locator('svg').evaluate((svg) => svg.outerHTML);
	const entry = (title: string) => month.getByRole('listitem').filter({ hasText: title }).first();
	expect(await look(calendar.locator(':scope > *').last())).toBe(await look(entry('Catan')));
	expect(await look(calendar.locator(':scope > *').nth(10))).toBe(await look(entry('Azul')));

	// Heute ist umrandet, auch mit Plakat, und sonst kein Tag.
	const today = page.getByTestId('kalender').first().getByTestId('heute');
	await expect(today.locator('svg')).toHaveCount(1);
	expect(await today.evaluate((cell) => getComputedStyle(cell).outlineStyle)).toBe('solid');
	await expect(page.getByTestId('heute')).toHaveCount(1);
});

test('das Formular trägt oben die Farben des gewählten Spiels und folgt der Auswahl', async ({ page }) => {
	const key = await account(page);
	const home = await newLocation(key, 'Zuhause');
	const azul = await newGame(key, home, { title: 'Azul', color: 1 });
	await newGame(key, home, { title: 'Catan', color: 4 });
	const color = (name?: string) =>
		sheet(page, name).locator('header').evaluate((node) => getComputedStyle(node).backgroundColor);
	await page.goto('/tagebuch/neu');
	await expect(sheet(page)).toBeVisible();
	const none = await color();
	await page.goto(`/tagebuch/neu?spiel=${azul.id}`);
	await expect(sheet(page)).toBeVisible();
	expect(await color()).toBe('rgb(255, 207, 92)');
	expect(none).not.toBe('rgb(255, 207, 92)');
	await sheet(page).getByLabel('Spiel', { exact: true }).selectOption('Catan');
	await expect.poll(() => color()).toBe('rgb(29, 49, 112)');
	// Nur der Kopf: Das Formular selbst bleibt ruhig.
	expect(await sheet(page).evaluate((node) => getComputedStyle(node).backgroundColor)).toBe('rgb(255, 255, 255)');
	const play = await restOk(key, 'POST', '/plays', { gameId: azul.id }, 201);
	await page.goto(`/tagebuch/${play.id}`);
	await expect(sheet(page, 'Partie bearbeiten')).toBeVisible();
	expect(await color('Partie bearbeiten')).toBe('rgb(255, 207, 92)');
});

test('der Name eines gelöschten Standorts bleibt beim Ändern erhalten', async ({ page }) => {
	const key = await account(page);
	const home = await newLocation(key, 'Zuhause');
	const away = await newLocation(key, 'Ferienhaus');
	const game = await newGame(key, home, { title: 'Azul' });
	const play = await restOk(key, 'POST', '/plays', { gameId: game.id, locationId: away, playedOn: '2026-12-01' }, 201);
	withDb((db) => db.prepare('DELETE FROM locations WHERE id = ?').run(away));
	await page.goto(`/tagebuch/${play.id}`);
	const place = sheet(page, 'Partie bearbeiten').getByLabel('Standort');
	await expect(place.locator('option:checked')).toHaveText('Ferienhaus');
	await page.getByLabel('Notiz').fill('Regen');
	await page.getByRole('button', { name: 'Speichern' }).click();
	await expect(toast(page, 'Gespeichert.')).toBeVisible();
	expect(await plays(key)).toMatchObject([{ note: 'Regen', locationId: null, locationName: 'Ferienhaus' }]);
	await page.getByRole('main').getByRole('listitem').getByRole('link').click();
	await place.selectOption('Zuhause');
	await page.getByRole('button', { name: 'Speichern' }).click();
	await expect(page.getByRole('dialog')).toHaveCount(0);
	expect(await plays(key)).toMatchObject([{ locationId: home, locationName: 'Zuhause' }]);
});

test('zeigt die neuesten 100 und auf Wunsch ältere', async ({ page }) => {
	const key = await account(page);
	const game = await newGame(key, await newLocation(key), { title: 'Azul' });
	withDb((db) => {
		const { account_id: id } = db.prepare('SELECT account_id FROM games WHERE id = ?').get(game.id) as { account_id: number };
		const insert = db.prepare("INSERT INTO plays (account_id, game_id, played_on, note) VALUES (?, ?, date('2026-12-01', ?), ?)");
		db.transaction(() => {
			for (let i = 0; i < 130; i++) insert.run(id, game.id, `-${i} days`, `Nr. ${i}`);
		})();
	});
	await page.goto('/tagebuch');
	const entries = page.getByRole('main').getByRole('listitem');
	await expect(entries).toHaveCount(100);
	// Die Liste bricht mitten im August ab, sein Kalender und seine Anzahl nicht.
	const august = page.locator('section', { has: page.getByRole('heading', { name: 'August 2026' }) });
	await expect(august.getByRole('listitem')).toHaveCount(8);
	await expect(august.getByText('31 Partien, 8 davon in der Liste')).toBeVisible();
	await expect(august.getByTestId('kalender').locator('svg')).toHaveCount(31);
	await expect(page.getByTestId('kalender')).toHaveCount(5);
	await page.getByRole('link', { name: 'Ältere anzeigen' }).click();
	await expect(entries).toHaveCount(130);
	await expect(page.getByRole('link', { name: 'Ältere anzeigen' })).toHaveCount(0);
	await expect(august.getByText('31 Partien', { exact: true })).toBeVisible();
	await expect(entries.nth(100).getByRole('link')).toBeFocused();
	await entries.nth(120).getByRole('link').click();
	await page.keyboard.press('Escape');
	await expect(page).toHaveURL('/tagebuch?anzahl=200');
	await expect(entries).toHaveCount(130);
});

test('Schließen führt dahin zurück, woher man kam', async ({ page }) => {
	const key = await account(page);
	const game = await newGame(key, await newLocation(key), { title: 'Azul' });
	await page.goto(`/spiele/${game.id}`);
	await page.getByRole('link', { name: 'Partie eintragen' }).click();
	await sheet(page).getByRole('button', { name: 'Abbrechen' }).click();
	await expect(page).toHaveURL(`/spiele/${game.id}`);
	await page.goto(`/tagebuch/neu?spiel=${game.id}`);
	await expect(sheet(page)).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(page).toHaveURL(`/spiele/${game.id}`);
	await page.getByRole('dialog', { name: 'Azul' }).getByRole('link', { name: 'Schließen' }).click();
	await expect(page.getByRole('dialog')).toHaveCount(0);
	await page.getByRole('link', { name: 'Tagebuch' }).click();
	const opener = page.getByRole('main').getByRole('link', { name: 'Partie eintragen' }).first();
	await opener.click();
	await page.keyboard.press('Escape');
	await expect(page).toHaveURL('/tagebuch');
	await expect(opener).toBeFocused();
});

test('fremde Partien und Spiele gibt es nicht', async ({ page }) => {
	const foreign = keyFor('tagebuch-fremd');
	const game = await newGame(foreign, await newLocation(foreign), { title: 'Geheim' });
	const play = await restOk(foreign, 'POST', '/plays', { gameId: game.id }, 201);
	const key = await account(page);
	await newGame(key, await newLocation(key), { title: 'Azul' });
	expect((await page.goto(`/tagebuch/${play.id}`))!.status()).toBe(404);
	expect((await page.goto('/tagebuch/abc'))!.status()).toBe(404);
	expect((await page.goto(`/tagebuch/neu?spiel=${game.id}`))!.status()).toBe(404);
	for (const action of ['speichern', 'loeschen']) {
		const response = await page.request.post(`/tagebuch/${play.id}?/${action}`, {
			headers: { origin: app },
			form: { note: 'übernommen', playedOn: '2026-12-01' },
			maxRedirects: 0
		});
		expect(response.status(), action).toBe(404);
	}
	expect(await plays(foreign)).toMatchObject([{ note: null }]);
});

test('ein leeres Tagebuch erklärt den Anfang', async ({ page }) => {
	const key = await account(page);
	await page.goto('/tagebuch/neu');
	await expect(page).toHaveURL('/tagebuch');
	await expect(page.getByText('Noch keine Partie eingetragen')).toBeVisible();
	await expect(page.getByRole('link', { name: 'Zu den Spielen' })).toBeVisible();
	await newGame(key, await newLocation(key), { title: 'Azul' });
	await page.reload();
	await expect(page.getByRole('main').getByRole('link', { name: 'Partie eintragen' })).toHaveCount(1);
});

test('bei 320 px passt das Formular auch mit langen Namen', async ({ page }) => {
	const key = await account(page);
	const game = await newGame(key, await newLocation(key, 'Ferienwohnung an der Ostseeküste bei Kühlungsborn'), {
		title: 'Donaudampfschifffahrtsgesellschaftskapitänspatent'
	});
	const name = 'Maximiliane-Theodora-Wilhelmine-von-und-zu-Hohenlohe';
	await restOk(key, 'POST', '/plays', { gameId: game.id, newPlayers: [name] }, 201);
	await page.setViewportSize({ width: 320, height: 640 });
	await page.goto(`/tagebuch/neu?spiel=${game.id}`);
	await expect(person(page, name)).toBeVisible();
	const overflow = () =>
		page.evaluate(() =>
			[document.documentElement, ...document.querySelectorAll('dialog[open] *')]
				.filter((node) => node.scrollWidth > node.clientWidth + 1 && getComputedStyle(node).overflowX !== 'visible')
				.map((node) => node.tagName + '.' + node.className)
		);
	expect(await overflow()).toEqual([]);
	await page.goto('/tagebuch');
	expect(await overflow()).toEqual([]);
});
