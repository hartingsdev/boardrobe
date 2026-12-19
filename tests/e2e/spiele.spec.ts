import { photo } from '../support/pictures';
import { brokenWords, splitWords } from '../support/words';
import { expect, test, type Page } from '../support/test';
import { keyFor, newGame, newLocation, restOk, signInAs, unique, withDb } from '../support/api';

// Jeder Test hat ein eigenes Konto (spiele-*); andere Dateien laufen parallel auf derselben Datenbank.
async function account(page: Page) {
	const user = unique('spiele').replace(' ', '-');
	await signInAs(page.context(), user);
	return keyFor(user);
}

const phone = { width: 390, height: 800 };
const desktop = { width: 1280, height: 800 };

const shelf = (page: Page, name: string) => page.getByRole('region', { name });
const titles = (page: Page, name: string) => shelf(page, name).getByRole('link').locator('b');
const choose = (page: Page, group: string, option: string) =>
	page.getByRole('group', { name: group }).getByText(option, { exact: true }).click();
/** Das offene Spiel: eine ganze Seite über der Sammlung. */
const detail = (page: Page) => page.getByRole('dialog');
const close = (page: Page) => detail(page).getByRole('link', { name: 'Schließen' }).click();
const toast = (page: Page, text: string) => page.getByRole('status').filter({ hasText: text });

test('leere Sammlung: erst ein Standort, dann das erste Spiel', async ({ page }) => {
	await account(page);
	await page.goto('/spiele');
	await expect(page.getByRole('link', { name: 'Spiel hinzufügen' })).toHaveCount(0);
	await page.getByRole('button', { name: 'Standort anlegen' }).click();
	await expect(page.getByText('Gib einen Namen ein.')).toBeVisible();
	await page.getByLabel('Name des Standorts').fill('Zuhause');
	await page.getByRole('button', { name: 'Standort anlegen' }).click();

	await page.getByRole('link', { name: 'Spiel hinzufügen' }).click();
	await expect(page).toHaveURL('/spiele/neu');
	await page.getByLabel('Titel').fill('Azul');
	await page.getByRole('button', { name: 'Spiel hinzufügen' }).click();
	await expect(page).toHaveURL(/\/spiele\/\d+$/);
	await expect(toast(page, '„Azul“ steht jetzt im Regal.')).toBeVisible();
	await expect(titles(page, 'Angaben fehlen')).toHaveText(['Azul']);
	await expect(detail(page)).toContainText('unbekannt');
	await expect(detail(page)).not.toContainText(/\bnull\b|\b0\b/);
});

test('5 Personen und 1 Std. zeigen genau die passenden Spiele, nach Empfehlung geordnet', async ({
	page
}) => {
	const key = await account(page);
	const home = await newLocation(key, 'Zuhause');
	const range = { minPlayers: 2, maxPlayers: 5 };
	await newGame(key, home, { title: 'Abseits', ...range, maxMinutes: 45, poorPlayers: [5] });
	await newGame(key, home, { title: 'Mittendrin', ...range, maxMinutes: 45, bestPlayers: [3], poorPlayers: [2] });
	await newGame(key, home, { title: 'Zenit', ...range, maxMinutes: 60, bestPlayers: [5] });
	await newGame(key, home, { title: 'Zu lang', ...range, maxMinutes: 90 });
	await newGame(key, home, { title: 'Nur zu viert', minPlayers: 2, maxPlayers: 4, maxMinutes: 45 });
	await newGame(key, home, { title: 'Rätsel', maxMinutes: 45 });

	await page.goto('/spiele');
	await expect(titles(page, '30 bis 60 min')).toHaveText([
		'Abseits',
		'Mittendrin',
		'Nur zu viert',
		'Rätsel',
		'Zenit'
	]);
	const requests: string[] = [];
	page.on('request', (request) => requests.push(request.url()));
	await choose(page, 'Wie viele seid ihr?', '5');
	await choose(page, 'Wie viel Zeit habt ihr?', '1 Std.');
	await expect(titles(page, '30 bis 60 min')).toHaveText(['Zenit', 'Mittendrin', 'Abseits']);
	await expect(titles(page, 'Angaben fehlen')).toHaveText(['Rätsel']);
	await expect(page.getByRole('link', { name: /Zenit/ })).toContainText('Zu fünft am besten');
	await expect(page.getByRole('link', { name: /Abseits/ })).toContainText('Zu fünft eher nicht');
	await expect(page.getByRole('link', { name: /Mittendrin/ })).not.toContainText('Zu fünft');
	await expect(page).toHaveURL('/spiele?personen=5&zeit=60');

	const search = page.getByRole('searchbox', { name: 'Spiel suchen' });
	await search.pressSequentially('gibt es nicht');
	await expect(page.getByRole('heading', { name: 'Dazu passt kein Spiel' })).toBeVisible();
	await expect(search).toHaveValue('gibt es nicht');
	await expect(search).toBeFocused();
	expect(requests).toEqual([]);
});

test('Filter überstehen Neuladen, Auswahl und Zurück', async ({ page }) => {
	await page.setViewportSize(phone);
	const key = await account(page);
	const home = await newLocation(key, 'Zuhause');
	await newGame(key, home, { title: 'Azul', minPlayers: 2, maxPlayers: 4, maxMinutes: 45 });
	await newGame(key, home, { title: 'Solo', minPlayers: 1, maxPlayers: 1, maxMinutes: 45 });

	await page.goto('/tagebuch');
	await page.getByRole('link', { name: 'Spiele' }).click();
	await choose(page, 'Wie viele seid ihr?', '4');
	await page.getByRole('searchbox').fill('az');
	const filtered = '/spiele?q=az&personen=4';
	await expect(page).toHaveURL(filtered);
	await page.reload();
	await expect(page.getByRole('radio', { name: '4' })).toBeChecked();
	await expect(page.getByRole('searchbox')).toHaveValue('az');
	await expect(titles(page, '30 bis 60 min')).toHaveText(['Azul']);

	await page.getByRole('link', { name: /Azul/ }).click();
	await expect(page.getByRole('dialog', { name: 'Azul' })).toBeVisible();
	await expect(page).toHaveURL(/\/spiele\/\d+\?q=az&personen=4$/);
	await page.goBack();
	await expect(page.getByRole('dialog')).toHaveCount(0);
	await expect(page).toHaveURL(filtered);
	await expect(page.getByRole('radio', { name: '4' })).toBeChecked();

	await page.getByRole('link', { name: 'Tagebuch' }).click();
	await expect(page).toHaveURL('/tagebuch');
	await page.goBack();
	await expect(page).toHaveURL(filtered);
	await expect(titles(page, '30 bis 60 min')).toHaveText(['Azul']);
});

test('der Schalter für den Hauptstandort erscheint ab zwei Standorten', async ({ page }) => {
	const key = await account(page);
	const home = await newLocation(key, 'Zuhause');
	await newGame(key, home, { title: 'Azul', maxMinutes: 45 });
	await page.goto('/spiele');
	await expect(titles(page, '30 bis 60 min')).toHaveText(['Azul']);
	const toggle = page.getByRole('button', { name: 'Nur Zuhause', exact: true });
	await expect(toggle).toHaveCount(0);

	const second = await newLocation(key, 'Standort 2');
	await newGame(key, second, { title: 'Catan', maxMinutes: 45 });
	await page.reload();
	await expect(page.getByRole('link', { name: /Catan/ })).toContainText('Steht hier: Standort 2');
	await expect(page.getByRole('link', { name: /Azul/ })).not.toContainText('Steht hier');
	await toggle.click();
	await expect(titles(page, '30 bis 60 min')).toHaveText(['Azul']);
	await expect(page).toHaveURL('/spiele?ort=haupt');
});

test('ein Spiel füllt bei jeder Breite den Bildschirm, in den Farben seines Plakats', async ({ page }) => {
	const key = await account(page);
	const home = await newLocation(key, 'Zuhause');
	const azul = await newGame(key, home, { title: 'Azul', maxMinutes: 45, color: 3 });
	for (const width of [320, 390, 768, 1280]) {
		await page.setViewportSize({ width, height: 800 });
		await page.goto('/spiele');
		const link = page.getByRole('link', { name: /Azul/ });
		await link.focus();
		await page.keyboard.press('Enter');
		await expect(page).toHaveURL(`/spiele/${azul.id}`);
		const game = page.getByRole('dialog', { name: 'Azul' });
		await expect(game).toBeVisible();
		await expect(game).toHaveCSS('background-color', 'rgb(255, 145, 102)');
		await expect
			.poll(() => game.boundingBox())
			.toEqual({ x: 0, y: 0, width: await page.evaluate(() => document.body.getBoundingClientRect().width), height: 800 });
		// Plakat oben, ab 720 px links; der Titel steht nie darauf.
		const poster = (await game.locator('svg[viewBox="0 0 300 400"]').boundingBox())!;
		const title = (await game.getByRole('heading', { name: 'Azul' }).boundingBox())!;
		expect(poster.x).toBe(0);
		expect(poster.y).toBe(0);
		if (width < 720) expect(title.y).toBeGreaterThanOrEqual(poster.y + poster.height);
		else expect(title.x).toBeGreaterThanOrEqual(poster.x + poster.width);

		await page.keyboard.press('Escape');
		await expect(detail(page)).toHaveCount(0);
		await expect(page).toHaveURL('/spiele');
		await expect(link).toBeFocused();
	}
});

test('ein direkter Link zeigt das Spiel; Schließen führt zu seinem Plakat in der Sammlung', async ({ page }) => {
	const key = await account(page);
	await newLocation(key, 'Zuhause');
	const rows = Array.from({ length: 60 }, (_, i) => ({ title: `Spiel ${i + 10}`, location: 'Zuhause', maxMinutes: 45 }));
	await restOk(key, 'POST', '/games/import', { dryRun: false, rows });
	const { id } = (await restOk(key, 'GET', '/games?text=Spiel%2060')).games[0];
	for (const size of [phone, desktop]) {
		await page.setViewportSize(size);
		await page.goto(`/spiele/${id}`);
		await expect(page.getByRole('dialog', { name: 'Spiel 60' })).toBeVisible();
		// Das Spiel ist wirklich modal: Die Sammlung darunter lässt sich nicht bedienen.
		await expect(page.locator('dialog:modal')).toHaveCount(1);
		await expect(detail(page).getByRole('link', { name: 'Schließen' })).toBeFocused();
		await close(page);
		await expect(page).toHaveURL('/spiele');
		await expect(detail(page)).toHaveCount(0);
		const tile = page.getByRole('link', { name: /Spiel 60/ });
		await expect(tile).toBeFocused();
		await expect(tile).toBeInViewport();
	}
});

test('auch nach einem direkten Aufruf liegt die Meldung über dem Spiel und nicht dahinter', async ({ page }) => {
	const key = await account(page);
	const home = await newLocation(key, 'Zuhause');
	await newLocation(key, 'Keller');
	const game = await newGame(key, home, { title: 'Azul' });
	for (const [size, target] of [[phone, 'Keller'], [desktop, 'Zuhause']] as const) {
		await page.setViewportSize(size);
		await page.goto(`/spiele/${game.id}`);
		await detail(page).getByRole('button', { name: target }).click();
		const message = page.getByText(`„Azul“ steht jetzt hier: ${target}`);
		await expect(message).toBeVisible();
		const onTop = await message.evaluate((element) => {
			const box = element.getBoundingClientRect();
			return document.elementFromPoint(box.x + box.width / 2, box.y + box.height / 2) === element;
		});
		expect(onTop).toBe(true);
	}
});

test.describe('ohne JavaScript', () => {
	test.use({ javaScriptEnabled: false });

	test('sind Sammlung, Spiel und Schließen da, und Umziehen geht', async ({ page }) => {
		const key = await account(page);
		const home = await newLocation(key, 'Zuhause');
		await newLocation(key, 'Keller');
		const azul = await newGame(key, home, { title: 'Azul', maxMinutes: 45 });
		for (const size of [phone, desktop]) {
			await page.setViewportSize(size);
			await page.goto('/spiele?zeit=60');
			const link = page.getByRole('link', { name: /Azul/ });
			await expect(link.locator('svg')).toBeVisible();
			await link.click();
			await expect(page).toHaveURL(`/spiele/${azul.id}?zeit=60`);
			const game = page.getByRole('dialog', { name: 'Azul' });
			// Die Sammlung dahinter ist unbedienbar: Der erste Tabstopp ist im Spiel.
			await page.keyboard.press('Tab');
			await expect(game.getByRole('link', { name: 'Schließen' })).toBeFocused();
			expect(await game.boundingBox()).toMatchObject({ x: 0, y: 0, height: 800 });
			await game.getByRole('button', { name: 'Keller' }).click();
			await expect(page.getByRole('dialog', { name: 'Azul' }).getByRole('button', { name: 'Keller' })).toHaveAttribute('aria-pressed', 'true');
			await page.getByRole('link', { name: 'Schließen' }).click();
			await expect(page).toHaveURL('/spiele?zeit=60');
			await expect(page.getByRole('dialog')).toHaveCount(0);
		}
	});
});

test('aus dem Spiel führt „Bearbeiten“ ins Formular und nicht zurück zur Liste', async ({ page }) => {
	const key = await account(page);
	const game = await newGame(key, await newLocation(key), { title: 'Azul' });
	await page.setViewportSize(phone);
	await page.goto('/spiele');
	await page.getByRole('link', { name: /Azul/ }).click();
	await page.getByRole('dialog').getByRole('link', { name: 'Bearbeiten' }).click();
	await expect(page.getByLabel('Titel')).toHaveValue('Azul');
	// Ein spätes `close` des entfernten Dialogs führte früher zurück.
	await page.waitForTimeout(300);
	await expect(page).toHaveURL(`/spiele/${game.id}/bearbeiten`);
});

for (const [name, leave] of [
	['Schließen', (page: Page) => close(page)],
	['Escape', (page: Page) => page.keyboard.press('Escape')],
	['Zurück', async (page: Page) => void (await page.goBack())]
] as const) {
	test(`${name} führt an dieselbe Stelle der Sammlung, der Fokus zum Plakat`, async ({ page }) => {
		const key = await account(page);
		await newLocation(key, 'Zuhause');
		const rows = Array.from({ length: 100 }, (_, i) => ({ title: `Spiel ${i + 100}`, location: 'Zuhause', maxMinutes: 45 }));
		await restOk(key, 'POST', '/games/import', { dryRun: false, rows });
		for (const size of [phone, desktop]) {
			await page.setViewportSize(size);
			await page.goto('/spiele');
			const link = page.getByRole('link', { name: /Spiel 175/ });
			await link.scrollIntoViewIfNeeded();
			const before = await page.evaluate(() => scrollY);
			expect(before).toBeGreaterThan(500);
			await link.click();
			await expect(page.getByRole('dialog', { name: 'Spiel 175' })).toBeVisible();
			await leave(page);
			await expect(page).toHaveURL('/spiele');
			await expect(detail(page)).toHaveCount(0);
			await expect.poll(() => page.evaluate(() => scrollY)).toBe(before);
			await expect(link).toBeFocused();
		}
	});
}

test('umziehen mit einem Tipp', async ({ page }) => {
	const key = await account(page);
	const home = await newLocation(key, 'Zuhause');
	await newLocation(key, 'Standort 2');
	const game = await newGame(key, home, { title: 'Azul', maxMinutes: 45 });
	await page.setViewportSize(phone);
	await page.goto(`/spiele/${game.id}?zeit=60`);
	const sheet = page.getByRole('dialog', { name: 'Azul' });
	await expect(sheet.getByRole('button', { name: 'Zuhause' })).toHaveAttribute('aria-pressed', 'true');
	await sheet.getByRole('button', { name: 'Standort 2' }).click();
	await expect(toast(page, '„Azul“ steht jetzt hier: Standort 2')).toBeVisible();
	await expect(sheet.getByRole('button', { name: 'Standort 2' })).toHaveAttribute('aria-pressed', 'true');
	await expect(page).toHaveURL(`/spiele/${game.id}?zeit=60`);
	await page.keyboard.press('Escape');
	await expect(page.getByRole('link', { name: /Azul/ })).toContainText('Steht hier: Standort 2');
});

test('Geschätztes ist gekennzeichnet und lässt sich bestätigen', async ({ page }) => {
	const key = await account(page);
	const home = await newLocation(key, 'Zuhause');
	const game = await newGame(key, home, {
		title: 'Azul',
		minPlayers: 2,
		maxPlayers: 4,
		bestPlayers: [3, 4],
		poorPlayers: [2],
		maxMinutes: 45,
		estimated: ['minPlayers', 'maxPlayers', 'bestPlayers', 'poorPlayers', 'maxMinutes']
	});
	await page.goto(`/spiele/${game.id}`);
	const confirm = detail(page).getByRole('button', { name: /Stimmt so/ });
	// Die Spielerzahl und beide Listen der Empfehlung stehen in einer Zeile und werden zusammen bestätigt.
	await expect(detail(page)).toContainText('2–4, am besten 3 oder 4, eher nicht 2');
	await expect(confirm).toHaveCount(2);
	await expect(detail(page).getByText('geschätzt', { exact: true })).toHaveCount(2);
	await detail(page).getByRole('button', { name: 'Stimmt so: Personen' }).click();
	await expect(toast(page, 'Personen: gilt jetzt als deine Angabe.')).toBeVisible();
	await expect(confirm).toHaveCount(1);
	await expect(confirm).toBeFocused();
	expect((await restOk(key, 'GET', `/games/${game.id}`)).estimated).toEqual(['maxMinutes']);
	await page.keyboard.press('Enter');
	await expect(confirm).toHaveCount(0);
	await expect(detail(page).getByRole('link', { name: 'Partie eintragen' })).toBeFocused();
});

test('eine Empfehlung ohne bekannte Spielerzahl steht in den Details ohne „unbekannt“', async ({ page }) => {
	const key = await account(page);
	const game = await newGame(key, await newLocation(key, 'Zuhause'), { title: 'Azul', bestPlayers: [3], poorPlayers: [1] });
	await page.goto(`/spiele/${game.id}`);
	const people = detail(page).getByRole('term').filter({ hasText: 'Personen' });
	await expect(people).toHaveCount(1);
	await expect(detail(page).getByRole('definition').first()).toHaveText('am besten 3, eher nicht 1');
	// Wo wirklich nichts bekannt ist, bleibt es bei „unbekannt“.
	const bare = await newGame(key, await newLocation(key, 'Keller'), { title: 'Catan' });
	await page.goto(`/spiele/${bare.id}`);
	await expect(detail(page).getByRole('definition').first()).toHaveText('unbekannt');
});

test('scheitert „Stimmt so“, bleibt der Fokus auf dem gedrückten Knopf und springt nicht zum ersten', async ({ page }) => {
	const key = await account(page);
	const game = await newGame(key, await newLocation(key, 'Zuhause'), {
		title: 'Azul',
		minPlayers: 2,
		maxPlayers: 4,
		complexity: 'mittel',
		estimated: ['minPlayers', 'maxPlayers', 'complexity']
	});
	await page.goto(`/spiele/${game.id}`);
	await expect(detail(page).getByRole('button', { name: /Stimmt so/ })).toHaveCount(2);
	await page.route(/\/spiele\/\d+\?\/bestaetigen/, (route) => route.abort());
	const second = detail(page).getByRole('button', { name: 'Stimmt so: Komplexität' });
	await second.click();
	await expect(toast(page, 'Das hat nicht geklappt. Versuch es noch einmal.')).toBeVisible();
	await expect(detail(page).getByRole('button', { name: /Stimmt so/ })).toHaveCount(2);
	await expect(second).toBeEnabled();
	await expect(second).toBeFocused();
	// Mit Tastatur genauso: Enter auf dem zweiten Knopf.
	await second.press('Enter');
	await expect(toast(page, 'Das hat nicht geklappt. Versuch es noch einmal.')).toBeVisible();
	await expect(second).toBeFocused();
});

test('Details nennen die empfohlene Spielerzahl, Platz und die letzten Partien', async ({ page }) => {
	const key = await account(page);
	const home = await newLocation(key, 'Zuhause');
	const game = await newGame(key, home, {
		title: 'Azul',
		minPlayers: 2,
		maxPlayers: 4,
		bestPlayers: [3, 4],
		poorPlayers: [2],
		complexity: 'mittel',
		tags: ['Legespiel', 'Familie'],
		note: '<b>Fliesen</b>\nzweite Zeile'
	});
	const other = await newGame(key, home, { title: 'Catan' });
	for (let day = 1; day <= 6; day++) {
		await restOk(key, 'POST', '/plays', { gameId: game.id, playedOn: `2026-11-0${day}`, newPlayers: ['Anna'] }, 201);
	}
	await restOk(key, 'POST', '/plays', { gameId: other.id, playedOn: '2026-11-01' }, 201);

	await page.goto(`/spiele/${game.id}`);
	const column = detail(page);
	await expect(column).toContainText('2–4, am besten 3 oder 4, eher nicht 2');
	await expect(column).not.toContainText('geschätzt');
	await expect(column).toContainText('Mittel');
	await expect(column).toContainText('Legespiel, Familie');
	await expect(column).toContainText('<b>Fliesen</b>');
	await expect(column).toContainText('6-mal, Platz 1 von 2');
	const plays = column.getByRole('list', { name: 'Letzte Partien' }).getByRole('listitem');
	await expect(plays).toHaveCount(5);
	await expect(plays.first()).toContainText('6. Nov. 2026');
	await expect(plays.first()).toContainText('Zuhause, mit Anna');
	await expect(column.getByRole('link', { name: 'Partie eintragen' })).toHaveAttribute(
		'href',
		`/tagebuch/neu?spiel=${game.id}`
	);

	await close(page);
	await page.getByRole('link', { name: /Catan/ }).click();
	await expect(column.getByRole('heading', { name: 'Catan' })).toBeVisible();
	await expect(column).not.toContainText('am besten');
});

test('mit Partien lässt sich ein Spiel archivieren, ohne nur nach Rückfrage löschen', async ({
	page
}) => {
	const key = await account(page);
	const home = await newLocation(key, 'Zuhause');
	const played = await newGame(key, home, { title: 'Azul', maxMinutes: 45 });
	const fresh = await newGame(key, home, { title: 'Catan', maxMinutes: 45 });
	await newGame(key, home, { title: 'Dominion', maxMinutes: 45 });
	await restOk(key, 'POST', '/plays', { gameId: played.id }, 201);

	await page.goto('/spiele?zeit=60');
	await page.getByRole('link', { name: /Azul/ }).click();
	await expect(detail(page).getByRole('button', { name: 'Löschen' })).toHaveCount(0);
	await detail(page).getByRole('button', { name: 'Archivieren' }).click();
	await expect(toast(page, '„Azul“ ist jetzt im Archiv.')).toBeVisible();
	await expect(page).toHaveURL('/spiele?zeit=60');
	await expect(titles(page, '30 bis 60 min')).toHaveText(['Catan', 'Dominion']);

	await page.getByRole('link', { name: /Catan/ }).click();
	await expect(detail(page).getByRole('button', { name: 'Archivieren' })).toHaveCount(0);
	await detail(page).getByRole('button', { name: 'Löschen' }).click();
	await detail(page).getByRole('button', { name: 'Abbrechen' }).click();
	await expect(detail(page).getByRole('button', { name: 'Löschen' })).toBeFocused();
	await detail(page).getByRole('button', { name: 'Löschen' }).click();
	await detail(page).getByRole('button', { name: 'Ja, löschen' }).click();
	await expect(toast(page, '„Catan“ ist gelöscht.')).toBeVisible();
	await expect(titles(page, '30 bis 60 min')).toHaveText(['Dominion']);
	expect((await restOk(key, 'GET', '/games')).games).toHaveLength(1);

	// Ein archiviertes Spiel bleibt über seinen Link erreichbar, ohne Knöpfe, die nicht gehen.
	await page.goto(`/spiele/${played.id}`);
	await expect(detail(page)).toContainText('Im Archiv');
	await expect(detail(page).getByRole('button', { name: 'Archivieren' })).toHaveCount(0);
	await expect(detail(page).getByRole('button', { name: 'Zuhause' })).toHaveCount(0);
	expect((await page.goto(`/spiele/${fresh.id}`))!.status()).toBe(404);
	await expect(page.getByText('Dieses Spiel gibt es nicht.')).toBeVisible();
});

test('bearbeiten: Fehler am Feld, Eingaben bleiben, nur Geändertes wird eigen', async ({ page }) => {
	const key = await account(page);
	const home = await newLocation(key, 'Zuhause');
	const second = await newLocation(key, 'Standort 2');
	const game = await newGame(key, home, {
		title: 'Azul',
		minPlayers: 2,
		maxPlayers: 4,
		tags: ['Legespiel'],
		estimated: ['minPlayers', 'maxPlayers', 'tags']
	});
	await page.goto(`/spiele/${game.id}?zeit=60`);
	await detail(page).getByRole('link', { name: 'Bearbeiten' }).click();
	await expect(page).toHaveURL(`/spiele/${game.id}/bearbeiten?zeit=60`);
	const max = page.getByLabel('Personen höchstens');
	await expect(max).toHaveValue('4');
	await expect(max).toHaveAccessibleDescription(
		'Geschätzt. Wenn du es änderst, gilt deine Angabe.'
	);
	await page.getByLabel('Titel').fill('Azul Mini');
	await page.getByLabel('Standort').selectOption('Standort 2');
	await max.fill('1');
	await choose(page, 'Komplexität', 'Leicht');
	await choose(page, 'Schon vor der App gespielt?', 'Ja');
	await expect(page.getByLabel('Motiv').getByRole('option')).toHaveCount(22);
	await expect(page.getByLabel('Motiv')).toHaveValue('');
	await page.getByLabel('Motiv').selectOption('Edelstein');
	await choose(page, 'Farbe des Plakats', 'Hellgrün');
	await page.getByLabel('Notiz').fill('Für zwischendurch');
	await page.getByRole('button', { name: 'Speichern' }).click();
	await expect(max).toHaveAccessibleDescription(/darf nicht unter der niedrigsten/);
	await expect(max).toBeFocused();
	await expect(page.getByLabel('Titel')).toHaveValue('Azul Mini');
	await expect(page.getByLabel('Notiz')).toHaveValue('Für zwischendurch');
	await expect(page.getByRole('radio', { name: 'Leicht' })).toBeChecked();

	await max.fill('5');
	await page.getByRole('button', { name: 'Speichern' }).click();
	await expect(page).toHaveURL(`/spiele/${game.id}?zeit=60`);
	await expect(toast(page, 'Gespeichert.')).toBeVisible();
	await expect(detail(page).getByRole('heading', { name: 'Azul Mini' })).toBeVisible();
	expect(await restOk(key, 'GET', `/games/${game.id}`)).toMatchObject({
		title: 'Azul Mini',
		locationId: second,
		minPlayers: 2,
		maxPlayers: 5,
		complexity: 'leicht',
		playedBefore: true,
		color: 5,
		motif: 'edelstein',
		note: 'Für zwischendurch',
		tags: ['Legespiel'],
		estimated: ['minPlayers', 'tags']
	});
});

for (const [name, leave, target] of [
	['Zurück', (page: Page) => page.goBack(), /\/spiele$/],
	['Bearbeiten', (page: Page) => detail(page).getByRole('link', { name: 'Bearbeiten' }).click(), /\/spiele\/\d+\/bearbeiten$/],
	['Partie eintragen', (page: Page) => detail(page).getByRole('link', { name: 'Partie eintragen' }).click(), /\/tagebuch\/neu\?spiel=\d+$/],
	[
		'Löschen',
		async (page: Page) => {
			await detail(page).getByRole('button', { name: 'Löschen' }).click();
			await detail(page).getByRole('button', { name: 'Ja, löschen' }).click();
		},
		/\/spiele$/
	]
] as const) {
	test(`${name} verlässt das offene Spiel ohne Fehler und bleibt am Ziel`, async ({ page }) => {
		const errors: string[] = [];
		page.on('pageerror', (error) => errors.push(error.message));
		const key = await account(page);
		const home = await newLocation(key, 'Zuhause');
		await newGame(key, home, { title: 'Azul' });
		await newGame(key, home, { title: 'Catan' });
		await page.goto('/mehr');
		await page.getByRole('navigation', { name: 'Bereiche' }).getByRole('link', { name: 'Spiele' }).click();
		await page.getByRole('link', { name: /Azul/ }).click();
		await expect(page.getByRole('dialog', { name: 'Azul' })).toBeVisible();
		await leave(page);
		await expect(page).toHaveURL(target);
		// Das `close` des entfernten Dialogs kommt später an und darf nicht noch einmal zurückführen.
		await page.waitForTimeout(300);
		await expect(page).toHaveURL(target);
		expect(errors).toEqual([]);
	});
}

test('nach dem Löschen bleibt die Sammlung an ihrer Stelle, der Fokus geht zur Überschrift', async ({ page }) => {
	const key = await account(page);
	await newLocation(key, 'Zuhause');
	const rows = Array.from({ length: 100 }, (_, i) => ({ title: `Spiel ${i + 100}`, location: 'Zuhause', maxMinutes: 45 }));
	await restOk(key, 'POST', '/games/import', { dryRun: false, rows });
	await page.setViewportSize(phone);
	await page.goto('/spiele');
	const link = page.getByRole('link', { name: /Spiel 150/ });
	await link.scrollIntoViewIfNeeded();
	const before = await page.evaluate(() => scrollY);
	expect(before).toBeGreaterThan(500);
	await link.click();
	await detail(page).getByRole('button', { name: 'Löschen' }).click();
	await detail(page).getByRole('button', { name: 'Ja, löschen' }).click();
	await expect(toast(page, '„Spiel 150“ ist gelöscht.')).toBeVisible();
	await expect(link).toHaveCount(0);
	await expect(page.getByRole('heading', { level: 1, name: 'Spiele' })).toBeFocused();
	expect(await page.evaluate(() => scrollY)).toBe(before);
});

test('passt ein umgezogenes Spiel nicht mehr zum Filter, geht der Fokus beim Schließen zur Überschrift', async ({ page }) => {
	const key = await account(page);
	const home = await newLocation(key, 'Zuhause');
	await newLocation(key, 'Keller');
	await newGame(key, home, { title: 'Azul' });
	await newGame(key, home, { title: 'Catan' });
	await page.goto('/spiele?ort=haupt');
	await page.getByRole('link', { name: /Azul/ }).click();
	await detail(page).getByRole('button', { name: 'Keller' }).click();
	await expect(detail(page).getByRole('button', { name: 'Keller' })).toHaveAttribute('aria-pressed', 'true');
	await close(page);
	await expect(page).toHaveURL('/spiele?ort=haupt');
	await expect(page.getByRole('link', { name: /Azul/ })).toHaveCount(0);
	await expect(page.getByRole('heading', { level: 1, name: 'Spiele' })).toBeFocused();
});

test('der Schalter nennt den Hauptstandort und kürzt lange Namen bei 320 px, ohne die Suche zu verdrängen', async ({ page }) => {
	const key = await account(page);
	const name = 'Ferienwohnung an der Ostseeküste';
	await newGame(key, await newLocation(key, name), { title: 'Azul' });
	await newLocation(key, 'Keller');
	await page.setViewportSize({ width: 320, height: 700 });
	await page.goto('/spiele');
	const toggle = page.getByRole('button', { name: `Nur ${name}`, exact: true });
	const box = (await toggle.boundingBox())!;
	expect(box.x + box.width).toBeLessThanOrEqual(await page.evaluate(() => document.body.clientWidth - 16));
	expect(box.height).toBeLessThanOrEqual(48);
	const label = toggle.getByText(`Nur ${name}`);
	await expect(label).toHaveCSS('text-overflow', 'ellipsis');
	expect(await label.evaluate((node) => node.scrollWidth > node.clientWidth)).toBe(true);
	expect((await page.getByRole('searchbox').boundingBox())!.width).toBeGreaterThanOrEqual(100);

	// Der übliche Name passt ganz hinein.
	withDb((db) => db.prepare('UPDATE locations SET name = ? WHERE name = ?').run('Zuhause', name));
	await page.reload();
	await page.evaluate(() => document.fonts.ready);
	const usual = page.getByRole('button', { name: 'Nur Zuhause', exact: true }).getByText('Nur Zuhause');
	// In Bruchteilen gemessen: Schon ein halber Pixel zu viel kürzt den Text.
	const [needed, available] = await usual.evaluate((node) => {
		const range = document.createRange();
		range.selectNodeContents(node);
		return [range.getBoundingClientRect().width, node.getBoundingClientRect().width];
	});
	expect(needed).toBeLessThanOrEqual(available);
});

test('gewöhnliche Wörter im Titel eines Spiels bleiben ganz, sehr lange werden getrennt', async ({ page }) => {
	const key = await account(page);
	const home = await newLocation(key, 'Zuhause');
	const usual = await newGame(key, home, { title: 'Städte und Ritter, Erweiterung für sechs (Sonderausgabe)' });
	const long = await newGame(key, home, { title: 'Donaudampfschifffahrtsgesellschaftskapitänspatent' });
	const split = () => splitWords(page.getByRole('dialog').getByRole('heading', { level: 2 }));
	for (const width of [320, 390, 768, 1280]) {
		await page.setViewportSize({ width, height: 800 });
		await page.goto(`/spiele/${usual.id}`);
		await page.evaluate(() => document.fonts.ready);
		expect(await split(), String(width)).toEqual([]);
	}
	await page.setViewportSize({ width: 320, height: 800 });
	await page.goto(`/spiele/${long.id}`);
	expect(await split()).toHaveLength(1);
});

const counts = (page: Page, list: string) => page.getByRole('group', { name: list, exact: true });
const count = (page: Page, list: string, n: number) =>
	counts(page, list).getByRole('button', { name: String(n), exact: true });

test('übliche lange Titel brechen auf der Spielseite und unter dem Plakat kein Wort ohne Trennstrich', async ({ page }) => {
	const key = await account(page);
	const home = await newLocation(key);
	const broken: string[] = [];
	for (const title of ['Carcassonne', 'Die Quacksalber von Quedlinburg', 'Heckmeck am Bratwurmeck', 'Scheibenwelt', 'Millionenstadt', 'Die Siedler von Catan', 'Mensch-ärgere-dich-nicht', 'Rock-Paper-Scissors Deluxe']) {
		const game = await newGame(key, home, { title });
		await page.goto(`/spiele/${game.id}`);
		await page.evaluate(() => document.fonts.ready);
		for (const width of [320, 360, 390, 412, 768, 1280]) {
			await page.setViewportSize({ width, height: 800 });
			for (const [place, node] of [
				['Spielseite', detail(page).getByRole('heading', { level: 2 })],
				['Sammlung', page.locator(`#spiel-${game.id} b`)]
			] as const) {
				for (const word of await brokenWords(node)) broken.push(`${place}: ${word} bei ${width} px`);
			}
		}
	}
	expect(broken).toEqual([]);
});

test('auch mit stark vergrößerter Schrift des Systems bricht unter dem Plakat und in Listen kein Wort ohne Trennstrich', async ({ page }) => {
	const key = await account(page);
	const home = await newLocation(key);
	const titles = ['Carcassonne', 'Burgen', 'Pandemie', 'Zauberberg', 'Himmelsscheibe', 'Mensch-ärgere-dich-nicht'];
	const games = [];
	for (const title of titles) games.push(await newGame(key, home, { title }));
	await page.setViewportSize({ width: 320, height: 800 });
	const away = await newLocation(key, 'Ferienwohnung Ostseeküste');
	games.push(await newGame(key, away, { title: 'Azul' }));
	titles.push('Azul');
	const broken: string[] = [];
	const whole = new Set<string>();
	for (const [path, node] of [
		['/spiele', (id: number) => page.locator(`#spiel-${id}`)],
		['/statistik?liste=offen', (id: number) => page.getByRole('dialog').locator(`a[href^="/spiele/${id}"] b`)]
	] as const) {
		await page.goto(path);
		await page.evaluate(() => document.fonts.ready);
		for (const size of ['100%', '150%', '200%', '250%']) {
			await page.evaluate((size) => (document.documentElement.style.fontSize = size), size);
			for (const [i, { id }] of games.entries()) {
				for (const word of await brokenWords(node(id))) broken.push(`${path}: ${word} bei ${size}`);
				if (!(await splitWords(node(id))).length) whole.add(titles[i]);
			}
		}
	}
	expect(broken).toEqual([]);
	expect(whole).toEqual(new Set(titles));
});

test('ein Titel mit Bindestrichen heißt auch für Vorleseprogramme so, wie er geschrieben ist', async ({ page }) => {
	const key = await account(page);
	const home = await newLocation(key);
	const title = 'Mensch-ärgere-dich-nicht';
	const game = await newGame(key, home, { title });
	await restOk(key, 'POST', '/plays', { gameId: game.id, playedOn: '2026-12-01' }, 201);
	for (const width of [320, 1280]) {
		await page.setViewportSize({ width, height: 800 });
		for (const path of ['/spiele', '/statistik', '/tagebuch']) {
			await page.goto(path);
			await expect(page.getByRole('main').getByRole('link', { name: title }).first(), `${path} bei ${width} px`).toBeVisible();
		}
	}
});

test('die Textsuche des Browsers findet Titel aus mehreren Wörtern in Sammlung, Tagebuch und Statistik', async ({ page }) => {
	const key = await account(page);
	const home = await newLocation(key);
	for (const title of ['Die Quacksalber von Quedlinburg', 'Catan – Das Spiel', 'Rock-Paper-Scissors Deluxe']) {
		const game = await newGame(key, home, { title });
		await restOk(key, 'POST', '/plays', { gameId: game.id, playedOn: '2026-12-01' }, 201);
	}
	const missed: string[] = [];
	for (const width of [390, 1280]) {
		await page.setViewportSize({ width, height: 800 });
		for (const path of ['/spiele', '/tagebuch', '/statistik']) {
			await page.goto(path);
			await expect(page.getByRole('main').getByText('Deluxe').first()).toBeVisible();
			for (const text of ['Die Quacksalber von Quedlinburg', 'Catan – Das Spiel', 'Rock-Paper-Scissors Deluxe', 'von Quedlinburg']) {
				const found = await page.evaluate((text) => {
					getSelection()!.removeAllRanges();
					// Text, Groß- und Kleinschreibung, rückwärts, am Ende von vorn
					return (window as unknown as { find(...options: unknown[]): boolean }).find(text, true, false, true);
				}, text);
				if (!found) missed.push(`${path} bei ${width} px: ${text}`);
			}
		}
	}
	expect(missed).toEqual([]);
});

test('Auswahl zurücksetzen leert alle Filter und setzt den Fokus auf die Überschrift', async ({ page }) => {
	const key = await account(page);
	await newGame(key, await newLocation(key, 'Zuhause'), { title: 'Azul' });
	await newLocation(key, 'Keller');
	await page.goto('/spiele?q=xyz&personen=5&zeit=30&ort=haupt');
	await page.getByRole('button', { name: 'Auswahl zurücksetzen' }).click();
	await expect(page).toHaveURL('/spiele');
	await expect(page.getByRole('link', { name: /Azul/ })).toBeVisible();
	await expect(page.getByRole('searchbox', { name: 'Spiel suchen' })).toHaveValue('');
	await expect(page.getByRole('radio', { name: 'Alle' })).toBeChecked();
	await expect(page.getByRole('radio', { name: 'Egal' })).toBeChecked();
	await expect(page.getByRole('button', { name: 'Nur Zuhause' })).toHaveAttribute('aria-pressed', 'false');
	await expect(page.getByRole('heading', { name: 'Spiele', level: 1 })).toBeFocused();
});

test('ein ungültiges Motiv oder eine ungültige Farbe ergibt ohne JavaScript das Formular mit Meldung, keinen Absturz', async ({ page }) => {
	const key = await account(page);
	const locationId = String(await newLocation(key));
	for (const wrong of <Record<string, string>[]>[{ color: '99' }, { motif: 'drache' }, { motif: 'constructor' }]) {
		const response = await page.request.post('/spiele/neu', {
			headers: { origin: 'http://127.0.0.1:4173', accept: 'text/html' },
			form: { title: 'Azul', locationId, ...wrong }
		});
		expect(response.status(), JSON.stringify(wrong)).toBe(400);
		expect(await response.text()).toContain('value="Azul"');
	}
});

test('das Formular ändert beide Listen der empfohlenen Spielerzahl; eine Zahl steht nur in einer', async ({
	page
}) => {
	await page.setViewportSize(desktop);
	const key = await account(page);
	const game = await newGame(key, await newLocation(key, 'Zuhause'), {
		title: 'Azul',
		minPlayers: 2,
		maxPlayers: 4,
		bestPlayers: [3],
		poorPlayers: [2],
		estimated: ['minPlayers', 'bestPlayers', 'poorPlayers']
	});
	await page.goto(`/spiele/${game.id}/bearbeiten`);

	// Nur die erlaubte Spielerzahl lässt sich wählen; die gespeicherten Zahlen sind gewählt.
	for (const list of ['Am besten mit', 'Eher nicht mit']) {
		for (const n of [1, 5, 6, 7, 8]) await expect(count(page, list, n)).toBeDisabled();
		for (const n of [2, 3, 4]) await expect(count(page, list, n)).toBeEnabled();
		await expect(counts(page, list).getByRole('button')).toHaveCount(8);
		await expect(counts(page, list)).toHaveAccessibleDescription('Geschätzt. Wenn du es änderst, gilt deine Angabe.');
	}
	await expect(count(page, 'Am besten mit', 3)).toHaveAttribute('aria-pressed', 'true');
	await expect(count(page, 'Eher nicht mit', 2)).toHaveAttribute('aria-pressed', 'true');

	// Eine Zahl, die in die andere Liste wechselt, verschwindet aus der ersten.
	await count(page, 'Am besten mit', 4).click();
	await count(page, 'Eher nicht mit', 3).click();
	await expect(count(page, 'Am besten mit', 3)).toHaveAttribute('aria-pressed', 'false');
	await expect(count(page, 'Eher nicht mit', 3)).toHaveAttribute('aria-pressed', 'true');
	await expect(page.getByText('3 steht jetzt bei „Eher nicht mit“ und nicht mehr bei „Am besten mit“.')).toBeAttached();
	await count(page, 'Am besten mit', 3).click();
	await expect(count(page, 'Eher nicht mit', 3)).toHaveAttribute('aria-pressed', 'false');
	await count(page, 'Am besten mit', 3).click();
	await count(page, 'Eher nicht mit', 3).click();

	await page.getByRole('button', { name: 'Speichern' }).click();
	await expect(page).toHaveURL(`/spiele/${game.id}`);
	// Beide Listen wurden geändert und gelten damit als eigene Angaben; die Spielerzahl bleibt geschätzt.
	expect(await restOk(key, 'GET', `/games/${game.id}`)).toMatchObject({
		bestPlayers: [4],
		poorPlayers: [2, 3],
		estimated: ['minPlayers']
	});
	await expect(detail(page)).toContainText('2–4, am besten 4, eher nicht 2 oder 3');
});

test('ein neues Spiel nimmt die Listen der empfohlenen Spielerzahl aus dem Formular', async ({ page }) => {
	const key = await account(page);
	await newLocation(key, 'Zuhause');
	await page.goto('/spiele/neu');
	await page.waitForLoadState('networkidle');
	await page.getByLabel('Titel').fill('Wingspan');
	// Ohne Grenzen ist jede Zahl wählbar; mit Grenzen sperren sich die übrigen.
	await expect(count(page, 'Am besten mit', 8)).toBeEnabled();
	await page.getByLabel('Personen mindestens').fill('1');
	await page.getByLabel('Personen höchstens').fill('5');
	await expect(count(page, 'Am besten mit', 6)).toBeDisabled();
	await count(page, 'Am besten mit', 4).click();
	await count(page, 'Am besten mit', 5).click();
	await count(page, 'Eher nicht mit', 1).click();
	await count(page, 'Eher nicht mit', 5).click();
	await page.getByRole('button', { name: 'Spiel hinzufügen' }).click();
	await expect(page).toHaveURL(/\/spiele\/\d+$/);
	const [created] = (await restOk(key, 'GET', '/games?text=Wingspan')).games;
	expect(created).toMatchObject({ minPlayers: 1, maxPlayers: 5, bestPlayers: [4], poorPlayers: [1, 5] });
	await expect(detail(page)).toContainText('1–5, am besten 4, eher nicht 1 oder 5');
	expect((await restOk(key, 'GET', `/games/${created.id}`)).estimated).toEqual([]);
});

test('ohne Änderung bleiben die Listen samt „geschätzt“ und gespeicherte Zahlen über 8 erhalten', async ({
	page
}) => {
	const key = await account(page);
	const game = await newGame(key, await newLocation(key, 'Zuhause'), {
		title: 'Großrunde',
		bestPlayers: [3, 12],
		poorPlayers: [10],
		estimated: ['bestPlayers']
	});
	await page.goto(`/spiele/${game.id}/bearbeiten`);
	// Ohne bekannte Spielerzahl ist jede Zahl wählbar, und die Zahlen über 8 sind zu sehen.
	await expect(counts(page, 'Am besten mit').getByRole('button')).toHaveCount(10);
	for (const n of [1, 8, 10, 12]) await expect(count(page, 'Am besten mit', n)).toBeEnabled();
	await expect(count(page, 'Am besten mit', 12)).toHaveAttribute('aria-pressed', 'true');
	await expect(count(page, 'Eher nicht mit', 10)).toHaveAttribute('aria-pressed', 'true');
	for (const n of [9, 11]) await expect(count(page, 'Am besten mit', n)).toHaveCount(0);

	await page.getByLabel('Notiz').fill('Nur die Notiz');
	await page.getByRole('button', { name: 'Speichern' }).click();
	await expect(page).toHaveURL(`/spiele/${game.id}`);
	expect(await restOk(key, 'GET', `/games/${game.id}`)).toMatchObject({
		bestPlayers: [3, 12],
		poorPlayers: [10],
		note: 'Nur die Notiz',
		estimated: ['bestPlayers']
	});
});

test('Zahlen außerhalb der Spielerzahl melden den Fehler an der Liste, die Eingaben bleiben', async ({ page }) => {
	await page.setViewportSize(phone);
	const key = await account(page);
	const game = await newGame(key, await newLocation(key, 'Zuhause'), {
		title: 'Azul',
		bestPlayers: [3, 12],
		poorPlayers: [1]
	});
	await page.goto(`/spiele/${game.id}/bearbeiten`);
	await page.getByLabel('Personen höchstens').fill('4');
	// Die gewählte 12 bleibt wählbar, damit sie sich abwählen lässt; die freie 9 nicht.
	await expect(count(page, 'Am besten mit', 12)).toBeEnabled();
	await expect(count(page, 'Am besten mit', 9)).toHaveCount(0);
	await expect(count(page, 'Am besten mit', 5)).toBeDisabled();
	await page.getByRole('button', { name: 'Speichern' }).click();

	const best = counts(page, 'Am besten mit');
	await expect(best).toBeFocused();
	await expect(best).toHaveAccessibleDescription('Bei „am besten mit“ passt die 12 nicht: Das Spiel erlaubt höchstens 4 Personen.');
	await expect(page.getByLabel('Personen höchstens')).toHaveValue('4');
	await expect(count(page, 'Am besten mit', 12)).toHaveAttribute('aria-pressed', 'true');
	expect((await restOk(key, 'GET', `/games/${game.id}`)).bestPlayers).toEqual([3, 12]);

	await count(page, 'Am besten mit', 12).click();
	await page.getByRole('button', { name: 'Speichern' }).click();
	await expect(page).toHaveURL(`/spiele/${game.id}`);
	expect(await restOk(key, 'GET', `/games/${game.id}`)).toMatchObject({
		maxPlayers: 4,
		bestPlayers: [3],
		poorPlayers: [1]
	});
});

test('bei 320 px bricht das Formular die Personenzahlen um, ohne seitlich zu scrollen, mit großen Tippflächen', async ({
	page
}) => {
	await page.setViewportSize({ width: 320, height: 700 });
	const key = await account(page);
	const game = await newGame(key, await newLocation(key, 'Zuhause'), {
		title: 'Großrunde',
		bestPlayers: [3, 12, 99],
		poorPlayers: [10, 11]
	});
	await page.goto(`/spiele/${game.id}/bearbeiten`);
	await page.waitForLoadState('networkidle');
	expect(
		await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
	).toBeLessThanOrEqual(0);
	for (const list of ['Am besten mit', 'Eher nicht mit']) {
		const buttons = await counts(page, list).getByRole('button').all();
		expect(buttons).toHaveLength(12);
		for (const button of buttons) {
			const box = (await button.boundingBox())!;
			expect(box.width).toBeGreaterThanOrEqual(44);
			expect(box.height).toBeGreaterThanOrEqual(44);
			expect(box.x + box.width).toBeLessThanOrEqual(320);
		}
	}
});

test('die Vorschau im Formular folgt Titel, Art, Motiv und Farbe sofort, ohne dass etwas verrutscht', async ({ page }) => {
	const key = await account(page);
	const game = await newGame(key, await newLocation(key), { title: 'Azul' });
	for (const width of [390, 1280]) {
		await page.setViewportSize({ width, height: 800 });
		await page.goto(`/spiele/${game.id}/bearbeiten`);
		const preview = page.getByTestId('vorschau');
		const look = () => preview.locator('svg').evaluate((svg) => svg.outerHTML);
		const height = () => page.evaluate(() => document.documentElement.scrollHeight);
		const before = await height();
		const seen = [await look()];
		const changed = async () => {
			await expect.poll(look).not.toBe(seen.at(-1));
			seen.push(await look());
			expect(await height()).toBe(before);
		};
		await page.getByLabel('Art', { exact: true }).fill('Würfelspiel');
		await changed();
		await page.getByLabel('Titel').fill('Azul, der Sommerpavillon');
		await changed();
		await page.getByLabel('Motiv').selectOption('Zug');
		await changed();
		await page.getByRole('radio', { name: 'Nachtblau' }).check();
		await changed();
		expect(seen.at(-1)).toContain('#1D3170');
		// Ein eigenes Bild schiebt nichts weg, was darüber steht.
		const tops = () =>
			page.evaluate(() =>
				[...document.querySelectorAll<HTMLElement>('select, input:not([type=hidden])')].map(
					(node) => node.getBoundingClientRect().top + scrollY
				)
			);
		const above = await tops();
		await page.getByLabel('Eigenes Bild (optional)').setInputFiles({ name: 'a.jpg', mimeType: 'image/jpeg', buffer: await photo(400, 300, 1) });
		await expect(page.getByText('Mit eigenem Bild gibt das Plakat nur noch die Farben vor.')).toBeVisible();
		const last = await page.getByLabel('Eigenes Bild (optional)').evaluate((node) =>
			[...document.querySelectorAll('select, input:not([type=hidden])')].indexOf(node)
		);
		expect((await tops()).slice(0, last + 1)).toEqual(above.slice(0, last + 1));
		await page.getByRole('button', { name: 'Auswahl verwerfen' }).click();
		// Neben dem Motiv ist die Vorschau zu sehen, ab 720 px über das ganze Formular.
		await page.getByLabel('Motiv').scrollIntoViewIfNeeded();
		await expect(preview.locator('svg')).toBeInViewport({ ratio: 0.9 });
	}
	// Gespeichert entsteht genau dieses Plakat.
	const last = await page.getByTestId('vorschau').locator('svg').evaluate((svg) => svg.outerHTML);
	await page.getByRole('button', { name: 'Speichern' }).click();
	await expect(detail(page)).toBeVisible();
	expect(await detail(page).locator('article svg').first().evaluate((svg) => svg.outerHTML)).toBe(last);
});

test('ist das Spiel inzwischen weg, sagt das Formular es und behält die Eingaben', async ({ page }) => {
	const key = await account(page);
	const game = await newGame(key, await newLocation(key), { title: 'Azul' });
	await page.goto(`/spiele/${game.id}/bearbeiten`);
	withDb((db) => db.prepare('DELETE FROM games WHERE id = ?').run(game.id));
	await page.getByLabel('Titel').fill('Azul Mini');
	await page.getByRole('button', { name: 'Speichern' }).click();
	await expect(page.getByRole('alert')).toHaveText('Dieses Spiel gibt es nicht.');
	await expect(page.getByLabel('Titel')).toHaveValue('Azul Mini');
});

test('Schließen behält die Filter und führt im Verlauf zurück, damit „Zurück“ danach nicht wirkungslos aussieht', async ({ page }) => {
	const key = await account(page);
	await newGame(key, await newLocation(key), { title: 'Azul', maxMinutes: 45 });
	await page.setViewportSize(desktop);
	await page.goto('/mehr');
	await page.getByRole('navigation', { name: 'Bereiche' }).getByRole('link', { name: 'Spiele' }).click();
	await choose(page, 'Wie viel Zeit habt ihr?', '1 Std.');
	await expect(page).toHaveURL('/spiele?zeit=60');
	await page.getByRole('link', { name: /Azul/ }).click();
	await expect(page).toHaveURL(/\/spiele\/\d+\?zeit=60$/);
	const button = (await detail(page).getByRole('link', { name: 'Schließen' }).boundingBox())!;
	expect(Math.min(button.width, button.height)).toBeGreaterThanOrEqual(44);
	await close(page);
	await expect(page).toHaveURL('/spiele?zeit=60');
	await expect(page.getByRole('radio', { name: '1 Std.' })).toBeChecked();
	// Ein Eintrag für die Liste, nicht zwei: Zurück verlässt sie und bleibt nicht auf derselben Ansicht stehen.
	await page.goBack();
	await expect(page).toHaveURL('/mehr');
});

test('ohne Sitzung gibt auch __data.json keine Daten', async ({ request }) => {
	const key = keyFor('spiele-daten');
	const game = await newGame(key, await newLocation(key, 'Geheimort'), { title: 'Geheimtitel' });
	for (const path of ['/spiele', `/spiele/${game.id}`, `/spiele/${game.id}/bearbeiten`]) {
		const response = await request.get(`${path}/__data.json`, { maxRedirects: 0 });
		// SvelteKit verpackt die Weiterleitung von `handle` für Datenanfragen in JSON; mehr steht nicht drin.
		expect(await response.json()).toEqual({
			type: 'redirect',
			status: 303,
			location: `/auth/login?next=${encodeURIComponent(path)}`
		});
	}
});

test('Einstieg und Filter stehen untereinander, ab 1100 px nebeneinander', async ({ page }) => {
	const key = await account(page);
	await newGame(key, await newLocation(key), { title: 'Azul' });
	await page.goto('/spiele');
	const box = async (width: number) => {
		await page.setViewportSize({ width, height: 800 });
		return {
			ask: (await page.getByRole('button', { name: 'Was spielen wir?' }).boundingBox())!,
			players: (await page.getByRole('group', { name: 'Wie viele seid ihr?' }).boundingBox())!,
			search: (await page.getByRole('searchbox').boundingBox())!
		};
	};
	for (const width of [320, 390, 768, 1099]) {
		const { ask, players, search } = await box(width);
		expect(players.y, String(width)).toBeGreaterThanOrEqual(ask.y + ask.height);
		expect(search.y).toBeGreaterThanOrEqual(players.y + players.height);
	}
	const { ask, players, search } = await box(1100);
	expect(players.x).toBeGreaterThanOrEqual(ask.x + ask.width);
	expect(search.y + search.height).toBeCloseTo(ask.y + ask.height, 0);
});

test('fällt der Server beim Speichern aus, bleiben die Eingaben', async ({ page }) => {
	const key = await account(page);
	await newLocation(key, 'Zuhause');
	await page.goto('/spiele/neu');
	await page.getByLabel('Titel').fill('Azul');
	await page.route('**/spiele/neu**', (route) =>
		route.request().method() === 'POST' ? route.abort() : route.continue()
	);
	await page.getByRole('button', { name: 'Spiel hinzufügen' }).click();
	await expect(page.getByRole('alert')).toContainText('Das hat nicht geklappt');
	await expect(page.getByLabel('Titel')).toHaveValue('Azul');
});

test('fremde Spiele gibt es nicht, auch nicht zum Ändern', async ({ page }) => {
	const foreign = keyFor('spiele-fremd');
	const game = await newGame(foreign, await newLocation(foreign), { title: 'Geheim' });
	const key = await account(page);
	const own = await newLocation(key, 'Zuhause');
	expect((await page.goto(`/spiele/${game.id}`))!.status()).toBe(404);
	expect((await page.goto(`/spiele/${game.id}/bearbeiten`))!.status()).toBe(404);
	expect((await page.goto('/spiele/abc'))!.status()).toBe(404);
	for (const action of ['umziehen', 'bestaetigen', 'archivieren', 'loeschen']) {
		const response = await page.request.post(`/spiele/${game.id}?/${action}`, {
			headers: { origin: 'http://127.0.0.1:4173' },
			form: { locationId: String(own), feld: 'tags' },
			maxRedirects: 0
		});
		expect(response.status(), action).toBe(404);
	}
	expect((await restOk(foreign, 'GET', `/games/${game.id}`)).title).toBe('Geheim');
});

test('„Was spielen wir?“ ist die Fläche oben mit drei Plakaten und kündigt den nächsten Schritt nur an', async ({ page }) => {
	const key = await account(page);
	const home = await newLocation(key);
	await newGame(key, home, { title: 'Azul', motif: 'fliesen' });
	await page.setViewportSize(desktop);
	await page.goto('/spiele');
	const ask = page.getByRole('button', { name: 'Was spielen wir?' });
	await expect(ask).toHaveCSS('background-color', 'rgb(210, 43, 69)');
	const posters = ask.locator('svg');
	// Ein eigenes Spiel, dazu feste Beispiele.
	await expect(posters).toHaveCount(3);
	await expect(ask).toContainText('Vorschläge kommen später dazu');
	await expect(ask).not.toContainText(/heute/i);
	const own = await page.getByRole('link', { name: /Azul/ }).locator('svg').innerHTML();
	expect(await posters.first().innerHTML()).toBe(own);

	await ask.click();
	await expect(page.getByRole('dialog', { name: 'Was spielen wir?' })).toContainText(
		'Vorschläge kommen im nächsten Schritt. Bis dahin helfen dir die Filter.'
	);
});

test('zwei Plakate nebeneinander am Handy, sechs am Rechner; alle Angaben stehen darunter', async ({ page }) => {
	const key = await account(page);
	const home = await newLocation(key, 'Zuhause');
	const second = await newLocation(key, 'Ferienwohnung an der Ostseeküste');
	const common = { minPlayers: 2, maxPlayers: 5, maxMinutes: 45, bestPlayers: [5] };
	for (const title of ['Azul', 'Catan', 'Dixit', 'Hanabi', 'Kingdomino', 'Muffin Time']) await newGame(key, home, { title, ...common });
	await newGame(key, second, { title: 'Donaudampfschifffahrtsgesellschaftskapitänspatent', ...common });
	await page.goto('/spiele?personen=5');
	const tiles = shelf(page, '30 bis 60 min').getByRole('link');
	await expect(tiles).toHaveCount(7);
	for (const [width, columns] of [[320, 2], [390, 2], [719, 2], [768, 4], [1280, 6]] as const) {
		await page.setViewportSize({ width, height: 800 });
		const boxes = await Promise.all((await tiles.all()).map(async (tile) => (await tile.boundingBox())!));
		expect(boxes.filter(({ y }) => y === boxes[0].y), String(width)).toHaveLength(columns);
		for (const tile of await tiles.all()) {
			const picture = (await tile.locator('svg').boundingBox())!;
			expect(picture.height / picture.width).toBeCloseTo(4 / 3, 2);
			const texts = await tile.locator('b, .facts, .advice').all();
			expect(texts.length).toBeGreaterThanOrEqual(3);
			for (const text of texts) expect((await text.boundingBox())!.y).toBeGreaterThanOrEqual(picture.y + picture.height);
		}
		expect(
			await page.evaluate(() => document.documentElement.scrollWidth - document.body.getBoundingClientRect().width)
		).toBeLessThanOrEqual(0);
		for (const label of await page.locator('fieldset label').all()) {
			expect((await label.boundingBox())!.width).toBeGreaterThanOrEqual(44);
		}
	}
	const far = page.getByRole('link', { name: /Donaudampf/ });
	await expect(far).toContainText('2–5 Pers., bis 45 min');
	await expect(far).toContainText('Zu fünft am besten');
	await expect(far).toContainText('Steht hier: Ferienwohnung an der Ostseeküste');
});

test('bei 100 Spielen zeichnet der Browser nur, was zu sehen ist; die Plätze stehen trotzdem fest', async ({ page }) => {
	const key = await account(page);
	await newLocation(key, 'Zuhause');
	const rows = Array.from({ length: 100 }, (_, i) => ({ title: `Spiel ${i + 100}`, location: 'Zuhause', maxMinutes: 45 }));
	await restOk(key, 'POST', '/games/import', { dryRun: false, rows });
	await page.setViewportSize(phone);
	await page.goto('/spiele');
	const tiles = shelf(page, '30 bis 60 min').getByRole('link');
	await expect(tiles).toHaveCount(100);
	const drawn = () =>
		tiles
			.locator('svg')
			.evaluateAll((all) => all.filter((svg) => svg.checkVisibility({ contentVisibilityAuto: true })).length);
	await expect.poll(drawn).toBeLessThan(20);
	expect(await drawn()).toBeGreaterThan(0);
	// Auch ein nie gezeichnetes Plakat hat schon seine Größe: Die Seite wird beim Rollen nicht länger.
	const height = () => page.evaluate(() => document.documentElement.scrollHeight);
	const before = await height();
	await tiles.last().scrollIntoViewIfNeeded();
	await expect(tiles.last().locator('svg')).toBeInViewport();
	expect(await height()).toBe(before);
	// Die Suche findet auch, was nie zu sehen war.
	await page.getByRole('searchbox').fill('187');
	await expect(tiles).toHaveCount(1);
	await expect(tiles).toContainText('Spiel 187');
});
