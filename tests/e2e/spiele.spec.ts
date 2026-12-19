import { expect, test, type Page } from '@playwright/test';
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
const detail = (page: Page) => page.getByRole('complementary', { name: 'Ausgewähltes Spiel' });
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
	await expect(page.getByText('Dazu passt kein Spiel.')).toBeVisible();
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
	const toggle = page.getByRole('button', { name: 'Nur Spiele am Standort Zuhause' });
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

test('Details stehen am Rechner rechts und am Handy als Blatt', async ({ page }) => {
	const key = await account(page);
	const home = await newLocation(key, 'Zuhause');
	const azul = await newGame(key, home, { title: 'Azul', maxMinutes: 45 });
	const catan = await newGame(key, home, { title: 'Catan', maxMinutes: 45 });

	await page.setViewportSize(desktop);
	await page.goto('/spiele');
	await expect(detail(page)).toContainText('Wähle ein Spiel aus dem Regal.');
	const link = page.getByRole('link', { name: /Azul/ });
	await link.click();
	await expect(page).toHaveURL(`/spiele/${azul.id}`);
	await expect(detail(page).getByRole('heading', { name: 'Azul' })).toBeVisible();
	await expect(page.getByRole('dialog')).toHaveCount(0);
	await expect(link).toHaveAttribute('aria-current', 'true');
	await page.getByRole('link', { name: /Catan/ }).click();
	await expect(detail(page).getByRole('heading', { name: 'Catan' })).toBeVisible();
	// Ein Wechsel der Auswahl stapelt sich nicht: Zurück schließt sie.
	await page.goBack();
	await expect(page).toHaveURL('/spiele');
	await expect(detail(page)).toContainText('Wähle ein Spiel aus dem Regal.');

	// Andere Bereiche haben keine rechte Spalte.
	await page.getByRole('link', { name: 'Tagebuch' }).click();
	await expect(page.getByRole('heading', { name: 'Tagebuch' })).toBeVisible();
	await expect(detail(page)).toBeHidden();
	await page.goBack();

	await page.setViewportSize(phone);
	const sheet = page.getByRole('dialog', { name: 'Azul' });
	await link.focus();
	await page.keyboard.press('Enter');
	await expect(sheet).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(sheet).toHaveCount(0);
	await expect(page).toHaveURL('/spiele');
	await expect(link).toBeFocused();

	// Auch ein direkter Link lässt sich schließen.
	await page.goto(`/spiele/${catan.id}`);
	await page.getByRole('dialog', { name: 'Catan' }).getByRole('button', { name: 'Schließen' }).click();
	await expect(page).toHaveURL('/spiele');
	await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('aus dem Blatt führt „Bearbeiten“ ins Formular und nicht zurück zur Liste', async ({ page }) => {
	const key = await account(page);
	const game = await newGame(key, await newLocation(key), { title: 'Azul' });
	await page.setViewportSize(phone);
	await page.goto('/spiele');
	await page.getByRole('link', { name: /Azul/ }).click();
	await page.getByRole('dialog').getByRole('link', { name: 'Bearbeiten' }).click();
	await expect(page.getByLabel('Titel')).toHaveValue('Azul');
	// Ein spätes `close` des entfernten Blatts führte früher zurück.
	await page.waitForTimeout(300);
	await expect(page).toHaveURL(`/spiele/${game.id}/bearbeiten`);
});

test('die Auswahl lässt die Liste an ihrer Stelle', async ({ page }) => {
	const key = await account(page);
	const home = await newLocation(key, 'Zuhause');
	const rows = Array.from({ length: 40 }, (_, i) => ({ title: `Spiel ${i + 10}`, location: 'Zuhause', maxMinutes: 45 }));
	await restOk(key, 'POST', '/games/import', { dryRun: false, rows });
	expect(home).toBeGreaterThan(0);
	await page.setViewportSize(phone);
	await page.goto('/spiele');
	const link = page.getByRole('link', { name: /Spiel 45/ });
	await link.scrollIntoViewIfNeeded();
	const before = await page.evaluate(() => scrollY);
	expect(before).toBeGreaterThan(500);
	await link.click();
	await expect(page.getByRole('dialog', { name: 'Spiel 45' })).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(page).toHaveURL('/spiele');
	await expect.poll(() => page.evaluate(() => scrollY)).toBe(before);
});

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
	await choose(page, 'Farbe der Schachtel', 'Hellgrün');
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

const counts = (page: Page, list: string) => page.getByRole('group', { name: list, exact: true });
const count = (page: Page, list: string, n: number) =>
	counts(page, list).getByRole('button', { name: String(n), exact: true });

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

test('Schließen in der rechten Spalte behält die jetzigen Filter', async ({ page }) => {
	const key = await account(page);
	await newGame(key, await newLocation(key), { title: 'Azul', maxMinutes: 45 });
	await page.setViewportSize(desktop);
	await page.goto('/spiele');
	const link = page.getByRole('link', { name: /Azul/ });
	await link.click();
	await choose(page, 'Wie viel Zeit habt ihr?', '1 Std.');
	const close = detail(page).getByRole('link', { name: 'Schließen' });
	expect((await close.boundingBox())!.height).toBeGreaterThanOrEqual(44);
	await close.click();
	await expect(page).toHaveURL('/spiele?zeit=60');
	await expect(page.getByRole('radio', { name: '1 Std.' })).toBeChecked();
	await expect(detail(page)).toContainText('Wähle ein Spiel aus dem Regal.');
	await expect(link).toBeFocused();
});

test('Schließen in der rechten Spalte führt im Verlauf zurück, damit „Zurück“ danach nicht wirkungslos aussieht', async ({ page }) => {
	const key = await account(page);
	await newGame(key, await newLocation(key), { title: 'Azul', maxMinutes: 45 });
	await page.setViewportSize(desktop);
	await page.goto('/mehr');
	await page.getByRole('navigation', { name: 'Bereiche' }).getByRole('link', { name: 'Spiele' }).click();
	await expect(page).toHaveURL('/spiele');
	const link = page.getByRole('link', { name: /Azul/ });
	await link.click();
	await expect(page).toHaveURL(/\/spiele\/\d+$/);
	await detail(page).getByRole('link', { name: 'Schließen' }).click();
	await expect(page).toHaveURL('/spiele');
	await expect(detail(page)).toContainText('Wähle ein Spiel aus dem Regal.');
	await expect(link).toBeFocused();
	// Ein Eintrag für die Liste, nicht zwei: Zurück verlässt sie und bleibt nicht auf derselben Ansicht stehen.
	await page.goBack();
	await expect(page).toHaveURL('/mehr');

	// Mit anderen Filtern als beim Öffnen führt Schließen nicht zurück, sondern ersetzt den Eintrag und behält sie.
	await page.getByRole('navigation', { name: 'Bereiche' }).getByRole('link', { name: 'Spiele' }).click();
	await link.click();
	await choose(page, 'Wie viel Zeit habt ihr?', '1 Std.');
	await detail(page).getByRole('link', { name: 'Schließen' }).click();
	await expect(page).toHaveURL('/spiele?zeit=60');
	await expect(page.getByRole('radio', { name: '1 Std.' })).toBeChecked();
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

test('die Suche steht allein in ihrer Zeile, wo die Personenzahl sonst umbricht', async ({ page }) => {
	const key = await account(page);
	await newGame(key, await newLocation(key), { title: 'Azul' });
	await page.setViewportSize({ width: 768, height: 800 });
	await page.goto('/spiele');
	const search = (await page.getByRole('searchbox').boundingBox())!;
	const players = (await page.getByRole('group', { name: 'Wie viele seid ihr?' }).boundingBox())!;
	expect(players.y).toBeGreaterThanOrEqual(search.y + search.height);
	expect(players.height).toBeLessThan(90);
	await page.setViewportSize(desktop);
	const beside = (await page.getByRole('searchbox').boundingBox())!;
	const wide = (await page.getByRole('group', { name: 'Wie viele seid ihr?' }).boundingBox())!;
	expect(beside.y + beside.height).toBeCloseTo(wide.y + wide.height, 0);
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

test('„Was spielen wir?“ kündigt den nächsten Schritt an', async ({ page }) => {
	const key = await account(page);
	await newGame(key, await newLocation(key), { title: 'Azul' });
	await page.goto('/spiele');
	await page.getByRole('button', { name: 'Was spielen wir?' }).click();
	await expect(page.getByRole('dialog', { name: 'Was spielen wir?' })).toContainText(
		'Vorschläge kommen im nächsten Schritt. Bis dahin helfen dir die Filter.'
	);
});

test('schwere Spiele haben dickere Schachteln, und bei 320 px passt alles', async ({ page }) => {
	const key = await account(page);
	const home = await newLocation(key, 'Zuhause');
	const second = await newLocation(key, 'Ferienwohnung an der Ostseeküste');
	const common = { minPlayers: 2, maxPlayers: 4, maxMinutes: 45 };
	await newGame(key, home, { title: 'Ohne', ...common });
	await newGame(key, home, { title: 'Leicht', complexity: 'leicht', ...common });
	await newGame(key, home, { title: 'Mittel', complexity: 'mittel', ...common });
	await newGame(key, home, { title: 'Schwer', complexity: 'schwer', ...common });
	await newGame(key, second, { title: 'Donaudampfschifffahrtsgesellschaftskapitänspatent', ...common });
	await page.setViewportSize(desktop);
	await page.goto('/spiele');
	for (const [title, height] of [['Ohne', 46], ['Leicht', 46], ['Mittel', 56], ['Schwer', 70]] as const) {
		expect((await page.getByRole('link', { name: title }).boundingBox())!.height).toBe(height);
	}
	// Das Motiv ist überall zu sehen, und kein Brett wird dafür zu schmal.
	await newGame(key, home, { title: 'Kurz', ...common, maxMinutes: 20 });
	await page.reload();
	const box = page.getByRole('link', { name: 'Schwer' });
	for (const width of [1280, 1100, 1024, 768, 720, 390, 320]) {
		await page.setViewportSize({ width, height: 700 });
		await expect(box.locator('svg')).toBeVisible();
		expect((await box.boundingBox())!.width, String(width)).toBeGreaterThan(255);
	}
	expect(
		await page.evaluate(
			() => document.documentElement.scrollWidth - document.body.getBoundingClientRect().width
		)
	).toBeLessThanOrEqual(0);
	for (const label of await page.locator('fieldset label').all()) {
		expect((await label.boundingBox())!.width).toBeGreaterThanOrEqual(44);
	}
});
