import { expect, test, type Page } from '../support/test';
import { brokenWords, extraLines, lineOnHover, underlines } from '../support/words';
import { keyFor, newGame, newLocation, restOk, signInAs, unique, withDb } from '../support/api';

async function account(page: Page) {
	const user = unique('statistik').replace(' ', '-');
	await signInAs(page.context(), user);
	return keyFor(user);
}

const list = (page: Page, name: string) => page.getByRole('region', { name });
const toast = (page: Page, text: string) => page.getByRole('status').filter({ hasText: text });
const daysAgo = (days: number) => new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);

/** Spiele `Spiel 01` bis `Spiel n`; das erste mit 9 Partien, dann 8, 6, danach 3 und weniger. */
async function collection(key: string, n: number) {
	const home = await newLocation(key, 'Zuhause');
	const counts = [9, 8, 6, 3, 3, ...Array(Math.max(n - 5, 0)).fill(1)];
	const games = [];
	for (let i = 0; i < n; i++) {
		const game = await newGame(key, home, { title: `Spiel ${String(i + 1).padStart(2, '0')}` });
		for (let k = 0; k < counts[i]; k++) {
			await restOk(key, 'POST', '/plays', { gameId: game.id, playedOn: daysAgo(10 + i + k) }, 201);
		}
		games.push(game);
	}
	return { home, games };
}

test('Listen zeigen fünf Spiele, auf Wunsch alle, und ein Tipp öffnet die Details', async ({ page }) => {
	const key = await account(page);
	const { games } = await collection(key, 16);
	await page.goto('/statistik');
	const often = list(page, 'Am häufigsten gespielt');
	const rows = often.getByRole('listitem');
	await expect(rows).toHaveCount(5);
	await expect(rows.first()).toContainText(/Platz 1.*Spiel 01.*9-mal gespielt/s);
	await expect(rows.nth(4)).toContainText(/4\..*Spiel 05.*3-mal/s);
	const bar = rows.nth(3).getByTestId('balken');
	const share = await bar.evaluate((node) => node.firstElementChild!.getBoundingClientRect().width / node.getBoundingClientRect().width);
	expect(share * 100).toBeGreaterThan(32.3);
	expect(share * 100).toBeLessThan(34.3);

	const ago = list(page, 'Lange nicht gespielt');
	await expect(ago.getByRole('listitem').first()).toContainText(/1\..*Spiel 16.*vor 25 Tagen/s);

	await often.getByRole('link', { name: 'Alle 16 Spiele anzeigen' }).click();
	const sheet = page.getByRole('dialog', { name: 'Am häufigsten gespielt' });
	await expect(sheet.getByRole('listitem')).toHaveCount(16);
	await expect(sheet.getByRole('listitem').first()).toContainText(/1\..*Spiel 01.*9-mal/s);
	await sheet.getByRole('link', { name: /Spiel 03/ }).click();
	await expect(page).toHaveURL(`/spiele/${games[2].id}`);
	await expect(page.getByRole('dialog')).toContainText('6-mal, Platz 3 von 16');
	// Zurück führt in die offene Liste.
	await page.goBack();
	await expect(sheet.getByRole('listitem')).toHaveCount(16);
	await page.keyboard.press('Escape');
	await expect(page).toHaveURL('/statistik');
	await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('das meistgespielte Spiel steht groß in seinen Farben; wer Platz 1 teilt, behält ihn in der Liste', async ({ page }) => {
	const key = await account(page);
	const home = await newLocation(key, 'Zuhause');
	for (const [title, color, count] of [['Azul', 1, 2], ['Catan', 4, 2], ['Risiko', 5, 1]] as const) {
		const game = await newGame(key, home, { title, color });
		for (let i = 0; i < count; i++) await restOk(key, 'POST', '/plays', { gameId: game.id, playedOn: daysAgo(1 + i) }, 201);
	}
	await page.goto('/statistik');
	const rows = list(page, 'Am häufigsten gespielt').getByRole('listitem');
	await expect(rows).toHaveText([/Platz 1\s*Azul\s*2-mal gespielt/, /1\.\s*Catan\s*2-mal/, /3\.\s*Risiko\s*1-mal/]);
	const winner = rows.first().getByRole('link');
	expect(await winner.evaluate((node) => getComputedStyle(node).backgroundColor)).toBe('rgb(255, 207, 92)');
	expect((await winner.boundingBox())!.height).toBeGreaterThan(2 * (await rows.nth(1).boundingBox())!.height);
	// Alle Zeilen haben ihr Plakat, auch in den anderen Listen.
	for (const row of await page.getByRole('main').getByRole('listitem').all()) await expect(row.locator('svg')).toHaveCount(1);
	await winner.click();
	await expect(page.getByRole('dialog', { name: 'Azul' })).toBeVisible();
});

test('der Titel auf Platz 1 bricht kein Wort ohne Trennstrich; „Carcassonne“ bleibt ganz', async ({ page }) => {
	const key = await account(page);
	const home = await newLocation(key, 'Zuhause');
	const game = await newGame(key, home, { title: 'Carcassonne' });
	await restOk(key, 'POST', '/plays', { gameId: game.id, playedOn: daysAgo(1) }, 201);
	const broken: string[] = [];
	for (const title of ['Carcassonne', 'Die Quacksalber von Quedlinburg', 'Heckmeck am Bratwurmeck', 'Scheibenwelt', 'Millionenstadt', 'Die Siedler von Catan', 'Mensch-ärgere-dich-nicht', 'Rock-Paper-Scissors Deluxe']) {
		await restOk(key, 'PATCH', `/games/${game.id}`, { title });
		await page.goto('/statistik');
		await page.evaluate(() => document.fonts.ready);
		const heading = list(page, 'Am häufigsten gespielt').getByRole('listitem').first().locator('b');
		for (const width of [320, 360, 390, 412, 768, 1280]) {
			await page.setViewportSize({ width, height: 800 });
			for (const word of await brokenWords(heading)) broken.push(`${word} bei ${width} px`);
			if (title.includes('-') && (await extraLines(heading)) > 0) broken.push(`${title} mit zu vielen Zeilen bei ${width} px`);
			if (title !== 'Carcassonne') continue;
			const lines = await heading.evaluate((node) => node.getBoundingClientRect().height / parseFloat(getComputedStyle(node).lineHeight));
			if (lines > 1.2) broken.push(`Carcassonne zweizeilig bei ${width} px`);
		}
	}
	expect(broken).toEqual([]);
});

test('unter dem Mauszeiger ist der ganze Titel unterstrichen, auf Platz 1 und in den Zeilen', async ({ page }) => {
	const key = await account(page);
	const home = await newLocation(key, 'Zuhause');
	for (const [title, count] of [['Die Quacksalber von Quedlinburg', 2], ['Mensch-ärgere-dich-nicht', 1]] as const) {
		const game = await newGame(key, home, { title });
		for (let i = 0; i < count; i++) await restOk(key, 'POST', '/plays', { gameId: game.id, playedOn: daysAgo(1 + i) }, 201);
	}
	await page.goto('/statistik');
	const rows = list(page, 'Am häufigsten gespielt').getByRole('listitem');
	// Am Handy ist ein Teil der Wörter auf Platz 1 ein eigener Kasten, am Rechner keines.
	for (const width of [390, 1280]) {
		await page.setViewportSize({ width, height: 800 });
		for (const n of [0, 1]) {
			const link = rows.nth(n).getByRole('link');
			const title = link.locator('b');
			await page.mouse.move(0, 0);
			expect((await underlines(title)).flatMap(({ lines }) => lines)).toEqual([]);
			await link.hover();
			// Genau eine Linie unter jedem Stück, auch unter den Leerzeichen, und auf Platz 1 überall 2 px stark.
			const pieces = await underlines(title);
			expect(pieces).toEqual(pieces.map(({ text }) => ({ text, lines: [n === 0 ? '2px' : 'auto'] })));
		}
	}
});

test('die Linie unter einem Titel hat keine Lücke, auch zwischen kurzen und langen Wörtern', async ({ page }) => {
	const key = await account(page);
	const home = await newLocation(key, 'Zuhause');
	// Ohne Unterlängen; in der Zeile stehen Wörter im Fließtext neben einem im eigenen Kasten.
	for (const [title, count] of [['Das Haus', 2], ['Carcassonne und Millionenstadt am Meer', 1]] as const) {
		const game = await newGame(key, home, { title });
		for (let i = 0; i < count; i++) await restOk(key, 'POST', '/plays', { gameId: game.id, playedOn: daysAgo(1 + i) }, 201);
	}
	await page.setViewportSize({ width: 700, height: 800 });
	await page.goto('/statistik');
	await page.evaluate(() => document.fonts.ready);
	const rows = list(page, 'Am häufigsten gespielt').getByRole('listitem');
	expect(await lineOnHover(page, rows.nth(0).locator('b'))).toBe(2);
	const mixed = rows.nth(1).locator('b');
	expect(new Set(await mixed.locator('span').evaluateAll((nodes) => nodes.map((node) => getComputedStyle(node).display)))).toEqual(new Set(['inline', 'inline-block']));
	expect(await lineOnHover(page, mixed)).toBeGreaterThanOrEqual(1);
});

test('mehrere Spiele ohne Partie gemeinsam markieren', async ({ page }) => {
	const key = await account(page);
	const home = await newLocation(key, 'Zuhause');
	for (let i = 1; i <= 7; i++) await newGame(key, home, { title: `Neu ${i}` });
	await page.goto('/statistik');
	const open = list(page, 'Noch keine Partie eingetragen');
	await expect(open.getByRole('listitem')).toHaveCount(5);
	await open.getByRole('button', { name: 'Schon gespielt' }).click();
	await expect(toast(page, 'Wähle zuerst Spiele aus.')).toBeVisible();

	await open.getByRole('checkbox', { name: 'Neu 1' }).check();
	await open.getByRole('checkbox', { name: 'Neu 2' }).check();
	await open.getByRole('button', { name: 'Noch nie gespielt' }).click();
	await expect(toast(page, '2 Spiele: noch nie gespielt')).toBeVisible();
	await expect(list(page, 'Noch nie gespielt').getByRole('listitem')).toHaveText([/Neu 1/, /Neu 2/]);
	await expect(open.getByRole('checkbox', { name: 'Neu 1' })).toHaveCount(0);

	// Im Blatt gilt die Auswahl aus der Liste weiter.
	await open.getByRole('checkbox', { name: 'Neu 3' }).check();
	await newGame(key, home, { title: 'Neu 8' });
	await page.reload();
	await open.getByRole('checkbox', { name: 'Neu 3' }).check();
	await open.getByRole('link', { name: 'Alle 6 Spiele anzeigen' }).click();
	const sheet = page.getByRole('dialog', { name: 'Noch keine Partie eingetragen' });
	await expect(sheet.getByRole('checkbox', { name: 'Neu 3' })).toBeChecked();
	await sheet.getByRole('checkbox', { name: 'Neu 8' }).check();
	await sheet.getByRole('button', { name: 'Schon gespielt' }).click();
	await expect(toast(page, '2 Spiele: schon gespielt')).toBeVisible();
	await expect(sheet.getByRole('listitem').filter({ hasText: 'Neu 8' })).toContainText('Schon gespielt');
	await expect(sheet.getByRole('checkbox', { name: 'Neu 8' })).not.toBeChecked();
	const { games } = await restOk(key, 'GET', '/games');
	const marks = Object.fromEntries(games.map((game: any) => [game.title, game.playedBefore]));
	expect(marks).toMatchObject({ 'Neu 1': false, 'Neu 2': false, 'Neu 3': true, 'Neu 4': null, 'Neu 8': true });
});

test('die Auswahl bleibt zwischen Liste und Blatt erhalten und ist immer beziffert', async ({ page }) => {
	const key = await account(page);
	const home = await newLocation(key, 'Zuhause');
	for (let i = 1; i <= 7; i++) await newGame(key, home, { title: `Neu ${i}` });
	await page.goto('/statistik');
	const open = list(page, 'Noch keine Partie eingetragen');
	const sheet = page.getByRole('dialog', { name: 'Noch keine Partie eingetragen' });
	await expect(open.getByText(/ausgewählt/)).toHaveCount(0);
	await open.getByRole('checkbox', { name: 'Neu 1' }).check();
	await expect(open.getByText('1 Spiel ausgewählt')).toBeVisible();
	await open.getByRole('link', { name: 'Alle 7 Spiele anzeigen' }).click();
	await expect(sheet.getByRole('checkbox', { name: 'Neu 1' })).toBeChecked();
	await sheet.getByRole('checkbox', { name: 'Neu 6' }).check();
	await sheet.getByRole('checkbox', { name: 'Neu 7' }).check();
	await page.keyboard.press('Escape');
	await expect(page.getByRole('dialog')).toHaveCount(0);
	// Was nur das Blatt zeigt, überlebt das Ankreuzen in der kurzen Liste.
	await open.getByRole('checkbox', { name: 'Neu 2' }).check();
	await open.getByRole('checkbox', { name: 'Neu 1' }).uncheck();
	await expect(open.getByText('3 Spiele ausgewählt')).toBeVisible();
	await open.getByRole('link', { name: 'Alle 7 Spiele anzeigen' }).click();
	for (const n of [1, 2, 3, 4, 5, 6, 7]) {
		await expect(sheet.getByRole('checkbox', { name: `Neu ${n}` })).toBeChecked({ checked: [2, 6, 7].includes(n) });
	}
	await sheet.getByRole('button', { name: 'Auswahl aufheben' }).click();
	await expect(sheet.getByRole('checkbox', { checked: true })).toHaveCount(0);
	await expect(sheet.getByText(/ausgewählt/)).toHaveCount(0);
	await sheet.getByRole('checkbox', { name: 'Neu 6' }).check();
	await page.keyboard.press('Escape');
	await open.getByRole('button', { name: 'Schon gespielt' }).click();
	await expect(toast(page, '1 Spiel: schon gespielt')).toBeVisible();
	const { games } = await restOk(key, 'GET', '/games');
	expect(games.filter((game: any) => game.playedBefore !== null).map((game: any) => game.title)).toEqual(['Neu 6']);
});

test('die Ansage der Auswahl ist schon da, bevor etwas ausgewählt ist, und braucht dann keinen Platz', async ({ page }) => {
	// Vorleseprogramme melden nur, was sich in einem Bereich ändert, den es schon gab: Ein Bereich, der erst mit
	// seinem Text entsteht, bleibt oft stumm.
	const key = await account(page);
	const home = await newLocation(key, 'Zuhause');
	for (let i = 1; i <= 3; i++) await newGame(key, home, { title: `Neu ${i}` });
	await page.goto('/statistik');
	const open = list(page, 'Noch keine Partie eingetragen');
	const announcement = open.locator('[aria-live="polite"]');
	await expect(announcement).toHaveCount(1);
	await expect(announcement).toBeEmpty();
	const gap = async () => {
		const above = (await open.getByRole('list').boundingBox())!;
		const below = (await open.getByRole('button', { name: 'Schon gespielt' }).boundingBox())!;
		return below.y - (above.y + above.height);
	};
	const rowGap = await open.locator('form').evaluate((form) => parseFloat(getComputedStyle(form).rowGap));
	// Der leere Bereich schiebt die Knöpfe nicht weg: dieselbe Lücke, wie sie sonst zwischen zwei Teilen liegt.
	expect(await gap()).toBeLessThanOrEqual(rowGap + 1);

	await open.getByRole('checkbox', { name: 'Neu 1' }).check();
	await expect(announcement).toHaveCount(1);
	await expect(announcement).toHaveText('1 Spiel ausgewählt');
	await open.getByRole('checkbox', { name: 'Neu 2' }).check();
	await expect(announcement).toHaveText('2 Spiele ausgewählt');
	await open.getByRole('button', { name: 'Auswahl aufheben' }).click();
	await expect(announcement).toHaveCount(1);
	await expect(announcement).toBeEmpty();
	expect(await gap()).toBeLessThanOrEqual(rowGap + 1);
});

test('auch mehr als 200 Spiele lassen sich auf einmal markieren', async ({ page }) => {
	const key = await account(page);
	const rows = (from: number, to: number) =>
		Array.from({ length: to - from }, (_, i) => ({ title: `Spiel ${from + i}`, location: 'Zuhause' }));
	await newLocation(key, 'Zuhause');
	await restOk(key, 'POST', '/games/import', { dryRun: false, rows: rows(0, 150) });
	await restOk(key, 'POST', '/games/import', { dryRun: false, rows: rows(150, 230) });
	await page.goto('/statistik?liste=offen');
	const sheet = page.getByRole('dialog');
	await sheet.getByRole('button', { name: 'Alle auswählen' }).click();
	await expect(sheet.getByText('230 Spiele ausgewählt')).toBeVisible();
	await sheet.getByRole('button', { name: 'Noch nie gespielt' }).click();
	await expect(toast(page, '230 Spiele: noch nie gespielt')).toBeVisible();
	await page.keyboard.press('Escape');
	await expect(page.getByRole('link', { name: 'Alle 230 Spiele anzeigen' })).toHaveAttribute('href', '/statistik?liste=nie');
});

test('ohne Partien lädt die Statistik zum Eintragen ein', async ({ page }) => {
	const key = await account(page);
	await page.goto('/statistik');
	await expect(page.getByRole('link', { name: 'Zu den Spielen' })).toBeVisible();
	await newGame(key, await newLocation(key), { title: 'Azul' });
	await page.reload();
	await expect(page.getByRole('main').getByRole('link', { name: 'Partie eintragen' })).toHaveAttribute('href', '/tagebuch/neu');
	await expect(list(page, 'Am häufigsten gespielt')).toHaveCount(0);
	await expect(list(page, 'Noch keine Partie eingetragen')).toContainText('Azul');
});

test('fremde Spiele lassen sich nicht markieren', async ({ page }) => {
	const foreign = keyFor('statistik-fremd');
	const game = await newGame(foreign, await newLocation(foreign), { title: 'Geheim' });
	await account(page);
	const response = await page.request.post('/statistik?/markieren', {
		headers: { origin: 'http://127.0.0.1:4173' },
		form: { spiel: String(game.id), gespielt: 'nein' },
		maxRedirects: 0
	});
	expect(response.status()).toBe(400);
	expect(withDb((db) => db.prepare('SELECT played_before AS p FROM games WHERE id = ?').get(game.id))).toEqual({ p: null });
	await page.goto('/statistik');
	await expect(page.getByText('Geheim')).toHaveCount(0);
});
