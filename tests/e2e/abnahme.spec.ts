import { readFile } from 'node:fs/promises';
import type { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { expect, test, type BrowserContext, type Page } from '../support/test';
import { app, connect, provider, rest, restOk } from '../support/api';
import { tokensFor } from '../support/oidc';
import { CAMERA, photo } from '../support/pictures';

// Abnahme (Fertig, wenn, Punkte 1, 3 und 5 des Entwurfs): Eine Person geht den ganzen Weg, in der Oberfläche und
// wie ein KI-Programm; dieselben Daten zeigen REST und MCP; eine zweite Person sieht davon nirgends etwas; und
// das Protokoll des Servers nennt nichts davon.
//
// Beide Konten melden sich wirklich über den Test-Anmeldedienst an. „marta“ und „jonas“ gibt es nur für
// diesen Test (OIDC_USERS in playwright.config.ts), damit kein anderer Test an ihren Daten etwas ändert.
// Alle Texte, die in Daten und damit nie ins Protokoll gehören, tragen `run`; so lässt sich überall mit
// einem Wort prüfen, ob etwas davon irgendwo steht, wo es nicht stehen darf.

const run = Date.now().toString(36);
const names = {
	home: `Zuhause ${run}`,
	cellar: `Keller ${run}`,
	hall: `Regal im Flur ${run}`,
	game: `Abnahme-Spiel ${run}`,
	gameNote: `Notiz zum Spiel ${run}`,
	player: `Zoë ${run}`,
	playNote: `Notiz der Partie ${run}`,
	key: `Abnahme ${run}`,
	aiGame: `KI-Spiel Eins ${run}`,
	aiOther: `KI-Spiel Zwei ${run}`,
	aiNote: `Notiz der KI ${run}`
};

const phone = { width: 390, height: 844 };
const desktop = { width: 1280, height: 800 };
// Bei offenem Blatt steht die Meldung im Blatt, und zwar außerhalb der Ansage (die hat sie schon gesprochen).
const toast = (page: Page, text: string) => page.getByText(text, { exact: true }).first();

/** Meldet über den Test-Anmeldedienst an; danach steht die Person dort, wohin sie wollte. */
async function signIn(page: Page, user: string, path: string) {
	await page.goto(path);
	await expect(page).toHaveURL(new RegExp(`^${provider}/interaction/`));
	await page.getByRole('button', { name: user }).click();
	await expect(page).toHaveURL(path);
}

const nav = (page: Page, name: string) =>
	page.getByRole('navigation', { name: 'Bereiche' }).getByRole('link', { name });

/** Legt unter „Mehr“ einen Schlüssel an, genau wie ein Mensch, und liefert ihn. */
async function createKey(page: Page, name: string): Promise<string> {
	await nav(page, 'Mehr').click();
	await page.getByRole('main').getByRole('link', { name: 'Zugänge für KI und API' }).click();
	await page.getByLabel('Wofür ist der Schlüssel?').fill(name);
	await page.getByRole('button', { name: 'Schlüssel anlegen' }).click();
	const shown = page.getByText(/^bsp_[\w-]{43}$/);
	await expect(shown).toBeVisible();
	const secret = (await shown.textContent())!.trim();
	await page.getByRole('button', { name: 'Fertig' }).click();
	return secret;
}

interface Outcome {
	isError: boolean;
	text: string;
	data: any;
}

/** Ruft ein Werkzeug auf, wie es ein KI-Programm täte. */
async function tool(client: Client, name: string, args: Record<string, unknown> = {}): Promise<Outcome> {
	const result = await client.callTool({ name, arguments: args });
	const [content] = result.content as { type: string; text: string }[];
	const isError = result.isError === true;
	if (!isError) expect(JSON.parse(content.text)).toEqual(result.structuredContent);
	return { isError, text: content.text, data: result.structuredContent };
}

/** Alles, was ein Zugang von den Daten sieht, über REST (Schlüssel) in einer Form, die sich vergleichen lässt. */
async function viaRest(key: string) {
	return {
		games: (await restOk(key, 'GET', '/games')).games as any[],
		locations: (await restOk(key, 'GET', '/locations')).locations as any[],
		players: (await restOk(key, 'GET', '/players')).players as any[],
		plays: (await restOk(key, 'GET', '/plays')).plays as any[],
		statistics: await restOk(key, 'GET', '/statistics')
	};
}

/** Dasselbe über MCP. */
async function viaMcp(client: Client) {
	return {
		games: (await tool(client, 'spiele_suchen')).data.games as any[],
		locations: (await tool(client, 'standorte_auflisten')).data.locations as any[],
		players: (await tool(client, 'mitspieler_auflisten')).data.players as any[],
		plays: (await tool(client, 'partien_auflisten')).data.plays as any[],
		statistics: (await tool(client, 'statistik')).data
	};
}

const sessionOf = async (context: BrowserContext) =>
	(await context.cookies(app)).find((cookie) => cookie.name === 'bs_session')!.value;

test('Abnahme: ein Weg durch die ganze App, dieselben Daten über REST und MCP, nichts für das zweite Konto', async ({ browser }) => {
	test.setTimeout(180_000);
	const logBefore = (await readFile('.e2e-data/server.log')).length;

	// ---------------------------------------------------------------- Marta: der Weg am Handy
	const martaContext = await browser.newContext({ baseURL: app, viewport: phone });
	const marta = await martaContext.newPage();
	let gameId = 0;
	let imageUrl = '';
	let martaKey = '';

	await test.step('anmelden, Standort und Spiel mit eigenem Bild anlegen', async () => {
		await signIn(marta, 'marta', '/spiele');
		// Erster Start: Standort, dann Spiel.
		await marta.getByLabel('Name des Standorts').fill(names.home);
		await marta.getByRole('button', { name: 'Standort anlegen' }).click();
		await marta.getByRole('link', { name: 'Spiel hinzufügen' }).click();
		await expect(marta).toHaveURL('/spiele/neu');
		await marta.getByLabel('Titel').fill(names.game);
		await marta.getByLabel('Personen mindestens').fill('2');
		await marta.getByLabel('Personen höchstens').fill('4');
		await marta.getByLabel('Minuten höchstens').fill('45');
		await marta.getByLabel('Notiz', { exact: true }).fill(names.gameNote);
		await marta.getByLabel('Eigenes Bild (optional)').setInputFiles({
			name: 'foto.jpg',
			mimeType: 'image/jpeg',
			buffer: await photo(1600, 1000, 6)
		});
		await marta.getByRole('button', { name: 'Spiel hinzufügen' }).click();
		await expect(toast(marta, `„${names.game}“ steht jetzt im Regal.`)).toBeVisible();
		await expect(marta).toHaveURL(/\/spiele\/\d+$/);
		gameId = Number(new URL(marta.url()).pathname.split('/').at(-1));
	});

	await test.step('eigenes Bild: in der Sammlung und auf der Spielseite, nur im eigenen Konto', async () => {
		const box = marta.locator(`#spiel-${gameId} img`);
		await expect(box).toBeVisible();
		await expect.poll(() => box.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
		const detail = marta.getByRole('dialog', { name: names.game });
		const big = detail.getByRole('img', { name: `Eigenes Bild von „${names.game}“` });
		await expect(big).toBeVisible();
		imageUrl = (await big.getAttribute('src'))!;
		const reply = await marta.request.get(imageUrl);
		expect(reply.status()).toBe(200);
		expect(reply.headers()['content-type']).toBe('image/webp');
		// Der Server hat das Bild neu kodiert: Kamera und Aufnahmeort stehen nicht mehr darin.
		expect((await reply.body()).includes(Buffer.from(CAMERA))).toBe(false);
	});

	await test.step('zweiten Standort anlegen und das Spiel umziehen', async () => {
		await marta.keyboard.press('Escape');
		await nav(marta, 'Mehr').click();
		await marta.getByRole('main').getByRole('link', { name: 'Standorte' }).click();
		await marta.getByLabel('Neuer Standort').fill(names.cellar);
		await marta.getByRole('button', { name: 'Standort anlegen' }).click();
		await expect(toast(marta, `„${names.cellar}“ ist angelegt.`)).toBeVisible();

		await nav(marta, 'Spiele').click();
		await marta.getByRole('main').getByRole('link', { name: new RegExp(names.game) }).click();
		const detail = marta.getByRole('dialog', { name: names.game });
		await detail.getByRole('button', { name: names.cellar }).click();
		await expect(toast(marta, `„${names.game}“ steht jetzt hier: ${names.cellar}`)).toBeVisible();
		await expect(detail.getByRole('button', { name: names.cellar })).toHaveAttribute('aria-pressed', 'true');
	});

	await test.step('Partie mit neuem Mitspieler und Notiz eintragen', async () => {
		const detail = marta.getByRole('dialog', { name: names.game });
		await detail.getByRole('link', { name: 'Partie eintragen' }).click();
		const sheet = marta.getByRole('dialog', { name: 'Partie eintragen' });
		// Der Standort der Partie ist der jetzige des Spiels.
		await expect(sheet.getByLabel('Standort').locator('option:checked')).toHaveText(names.cellar);
		const group = sheet.getByRole('group', { name: 'Wer war dabei?' });
		await group.getByLabel('Neuer Mitspieler').fill(names.player);
		await group.getByRole('button', { name: 'Hinzufügen' }).click();
		await sheet.getByLabel('Notiz (optional)').fill(names.playNote);
		await sheet.getByRole('button', { name: 'Partie eintragen' }).click();
		await expect(toast(marta, 'Partie eingetragen')).toBeVisible();
		await expect(marta.getByRole('dialog', { name: names.game })).toContainText('1-mal, Platz 1 von 1');
	});

	await test.step('Partie im Tagebuch und in der Statistik wiederfinden', async () => {
		await marta.keyboard.press('Escape');
		await nav(marta, 'Tagebuch').click();
		const entry = marta.getByRole('main').getByRole('listitem').filter({ hasText: names.game });
		await expect(entry).toContainText(names.player);
		await nav(marta, 'Statistik').click();
		const most = marta.getByRole('region', { name: 'Am häufigsten gespielt' }).getByRole('listitem').filter({ hasText: names.game });
		await expect(most).toContainText('1-mal');
		await expect(most).toContainText('Platz 1');
	});

	await test.step('Schlüssel für KI und API anlegen', async () => {
		martaKey = await createKey(marta, names.key);
		expect(martaKey).toMatch(/^bsp_/);
	});

	// ---------------------------------------------------------------- dieselben Daten über REST und MCP
	const martaClient = await connect(martaKey);
	const martaToken = (await tokensFor(provider, 'marta')).accessToken;
	const martaOAuth = await connect(martaToken);
	try {
		await test.step('REST, MCP mit Schlüssel und MCP mit Anmeldung sehen dieselben Daten wie die Oberfläche', async () => {
			const rested = await viaRest(martaKey);
			const cellar = rested.locations.find(({ name }) => name === names.cellar);
			expect(rested.locations.map(({ name }) => name)).toEqual([names.home, names.cellar]);
			expect(rested.games).toMatchObject([
				{ id: gameId, title: names.game, locationId: cellar.id, minPlayers: 2, maxPlayers: 4, maxMinutes: 45, note: names.gameNote, hasImage: true }
			]);
			// Die Kennung des Bildes gibt keine Schnittstelle her: Sie nützt nur mit der Sitzung der Oberfläche.
			expect(JSON.stringify(rested)).not.toContain(new URL(imageUrl, app).searchParams.get('v')!);
			expect(rested.players.map(({ name }) => name)).toEqual([names.player]);
			expect(rested.plays).toMatchObject([
				{ game: { id: gameId, title: names.game }, locationName: names.cellar, note: names.playNote, players: [{ name: names.player }] }
			]);
			expect(rested.statistics.mostPlayed).toMatchObject([{ game: { id: gameId }, count: 1, rank: 1 }]);

			// Eine Suche mit dem Titel in der Adresse: Würde das Protokoll Adressen samt Suchtext nennen, träfe es der
			// Test im Protokoll unten.
			const searched = (await restOk(martaKey, 'GET', `/games?text=${encodeURIComponent(names.game)}`)).games;
			expect(searched).toMatchObject([{ id: gameId, title: names.game }]);

			for (const client of [martaClient, martaOAuth]) {
				const seen = await viaMcp(client);
				expect(seen.locations).toEqual(rested.locations);
				expect(seen.players).toEqual(rested.players);
				expect(seen.plays).toEqual(rested.plays);
				expect(seen.games).toMatchObject([{ id: gameId, title: names.game, locationId: cellar.id }]);
				expect(seen.statistics.mostPlayed).toMatchObject([{ game: { id: gameId, title: names.game }, count: 1, rank: 1 }]);
				const read = await tool(client, 'spiel_lesen', { id: gameId });
				expect(read.data).toEqual(rested.games[0]);
			}
		});

		await test.step('Sammelimport wie durch eine KI: Standort anlegen, Probelauf, Import mit Schätzungen und empfohlener Spielerzahl', async () => {
			const hall = (await tool(martaClient, 'standort_anlegen', { name: names.hall })).data;
			expect(hall).toMatchObject({ name: names.hall, isMain: false, gameCount: 0 });

			const estimated = ['minPlayers', 'maxPlayers', 'bestPlayers', 'poorPlayers', 'minMinutes', 'maxMinutes', 'complexity', 'tags'];
			const rows = [
				{
					title: names.aiGame,
					location: names.hall,
					minPlayers: 2,
					maxPlayers: 5,
					bestPlayers: [3, 4],
					poorPlayers: [2],
					minMinutes: 30,
					maxMinutes: 60,
					complexity: 'mittel',
					tags: ['Kartenspiel'],
					note: names.aiNote,
					estimated
				},
				{ title: names.aiOther, location: names.hall, minPlayers: 1, maxPlayers: 4, bestPlayers: [2], tags: ['Würfelspiel'], estimated: ['minPlayers', 'maxPlayers', 'bestPlayers', 'tags'] },
				// Das Spiel gibt es schon, aber am anderen Standort: angelegt und gemeldet.
				{ title: names.game, location: names.hall },
				{ title: `Ohne Standort ${run}`, location: `Gibt es nicht ${run}` },
				// Derselbe Titel am selben Standort noch einmal: Dublette.
				{ title: names.aiGame.toUpperCase(), location: names.hall }
			];
			const before = (await tool(martaClient, 'spiele_suchen')).data.total;

			const dry = await tool(martaClient, 'spiele_importieren', { rows });
			expect(dry.data.dryRun).toBe(true);
			expect(dry.data.rows.map(({ status }: { status: string }) => status)).toEqual(['created', 'created', 'created_elsewhere', 'error', 'duplicate']);
			expect(dry.data.rows.every((row: object) => !('gameId' in row))).toBe(true);
			expect(dry.data.rows[3].message).toContain('gibt es nicht');
			// Der Probelauf hat nichts gespeichert.
			expect((await tool(martaClient, 'spiele_suchen')).data.total).toBe(before);
			expect((await viaRest(martaKey)).games).toHaveLength(before);

			const real = await tool(martaClient, 'spiele_importieren', { rows, probelauf: false });
			expect(real.data.dryRun).toBe(false);
			expect(real.data.rows.map(({ status }: { status: string }) => status)).toEqual(['created', 'created', 'created_elsewhere', 'error', 'duplicate']);
			expect(real.data.rows.filter(({ gameId }: { gameId?: number }) => typeof gameId === 'number')).toHaveLength(3);

			// Am richtigen Standort, mit Schätzung und empfohlener Spielerzahl, für REST und MCP gleich.
			const atHall = (await restOk(martaKey, 'GET', `/games?locationId=${hall.id}`)).games as any[];
			expect(atHall.map(({ title }) => title).sort()).toEqual([names.aiGame, names.aiOther, names.game].sort());
			const imported = atHall.find(({ title }) => title === names.aiGame);
			expect(imported).toMatchObject({ bestPlayers: [3, 4], poorPlayers: [2], minPlayers: 2, maxPlayers: 5, complexity: 'mittel', locationId: hall.id });
			expect(imported.estimated).toEqual(estimated);
			const viaTool = await tool(martaOAuth, 'spiel_lesen', { id: imported.id });
			expect(viaTool.data).toEqual(imported);
			expect((await tool(martaClient, 'standorte_auflisten')).data.locations).toContainEqual({ ...hall, gameCount: 3 });
		});
	} finally {
		await martaClient.close();
		await martaOAuth.close();
	}

	await test.step('die importierten Spiele stehen am Handy richtig, mit Hinweis auf die Schätzung, und „Stimmt so“ bestätigt sie', async () => {
		await nav(marta, 'Spiele').click();
		const people = marta.getByRole('group', { name: 'Wie viele seid ihr?' });
		await people.getByText('3', { exact: true }).click();
		const box = marta.getByRole('main').getByRole('link', { name: new RegExp(names.aiGame) });
		await expect(box).toContainText('Zu dritt am besten');
		await expect(box).toContainText(names.hall);
		await box.click();
		const detail = marta.getByRole('dialog', { name: names.aiGame });
		await expect(detail).toContainText('am besten 3 oder 4, eher nicht 2');
		await expect(detail.getByText('geschätzt', { exact: true })).toHaveCount(4);
		await detail.getByRole('button', { name: 'Stimmt so: Personen' }).click();
		await expect(toast(marta, 'Personen: gilt jetzt als deine Angabe.')).toBeVisible();
		const confirmed = (await restOk(martaKey, 'GET', '/games')).games.find(({ title }: { title: string }) => title === names.aiGame);
		expect(confirmed.estimated).toEqual(['minMinutes', 'maxMinutes', 'complexity', 'tags']);
	});

	const martaSession = await sessionOf(martaContext);
	const martaRest = await viaRest(martaKey);

	// ---------------------------------------------------------------- Jonas: das zweite Konto
	const jonasContext = await browser.newContext({ baseURL: app, viewport: desktop });
	const jonas = await jonasContext.newPage();
	let jonasKey = '';
	await signIn(jonas, 'jonas', '/spiele');
	const jonasSession = await sessionOf(jonasContext);
	expect(jonasSession).not.toBe(martaSession);

	await test.step('Oberfläche: nichts von Marta, weder in den Bereichen noch unter ihren Adressen', async () => {
		await expect(jonas.getByLabel('Name des Standorts')).toBeVisible();
		for (const path of ['/spiele', '/tagebuch', '/statistik', '/mehr', '/mehr/standorte', '/mehr/mitspieler', '/mehr/archiv', '/mehr/zugaenge']) {
			await jonas.goto(path);
			await expect(jonas.getByRole('heading', { level: 1 })).toBeVisible();
			await jonas.waitForLoadState('networkidle');
			await expect(jonas.getByText(run), path).toHaveCount(0);
			expect(await jonas.content(), path).not.toContain(run);
		}
		await jonas.goto('/statistik');
		await expect(jonas.getByText('Noch nichts zu zählen')).toBeVisible();
		for (const path of [`/spiele/${gameId}`, `/spiele/${gameId}/bearbeiten`, `/tagebuch/${martaRest.plays[0].id}`, imageUrl, `${imageUrl.replace('gross', 'klein')}`]) {
			const reply = await jonasContext.request.get(path);
			expect(reply.status(), path).toBe(404);
			expect(await reply.text(), path).not.toContain(run);
		}
		const exported = await jonasContext.request.get('/mehr/export/datei');
		expect(exported.status()).toBe(200);
		expect(await exported.text()).not.toContain(run);
		// Marta sieht ihre Daten dagegen in ihrem Export.
		expect(await (await martaContext.request.get('/mehr/export/datei')).text()).toContain(names.game);
		jonasKey = await createKey(jonas, `Schlüssel von Jonas ${run}`);
	});

	const jonasToken = (await tokensFor(provider, 'jonas')).accessToken;
	const jonasClient = await connect(jonasKey);
	const jonasOAuth = await connect(jonasToken);
	try {
		await test.step('REST: leer, und fremde Nummern gibt es nicht (404, nie „verboten“)', async () => {
			const seen = await viaRest(jonasKey);
			expect(seen.games).toEqual([]);
			expect(seen.locations).toEqual([]);
			expect(seen.players).toEqual([]);
			expect(seen.plays).toEqual([]);
			expect(seen.statistics).toMatchObject({ mostPlayed: [], longestAgo: [], neverPlayed: [], noPlayYet: [] });
			expect(JSON.stringify(seen)).not.toContain(run);

			const game = martaRest.games.find(({ title }) => title === names.game);
			const play = martaRest.plays[0];
			const cellar = martaRest.locations.find(({ name }) => name === names.cellar);
			for (const [method, path, body] of [
				['GET', `/games/${game.id}`, undefined],
				['PATCH', `/games/${game.id}`, { title: 'Übernommen' }],
				['POST', `/games/${game.id}/archive`, {}],
				['POST', `/plays`, { gameId: game.id }],
				['PATCH', `/plays/${play.id}`, { note: 'Übernommen' }],
				['DELETE', `/plays/${play.id}`, undefined],
				['GET', `/plays?gameId=${game.id}`, undefined],
				['GET', `/games?locationId=${cellar.id}`, undefined]
			] as const) {
				const reply = await rest(jonasKey, method, path, body);
				expect(reply.status, `${method} ${path}`).toBe(404);
				expect(reply.body.error.code).toBe('not_found');
				expect(JSON.stringify(reply.body)).not.toContain(run);
			}
		});

		await test.step('MCP mit Schlüssel und mit Anmeldung: leer, und fremde Nummern gibt es nicht', async () => {
			for (const client of [jonasClient, jonasOAuth]) {
				const seen = await viaMcp(client);
				expect(seen).toMatchObject({ games: [], locations: [], players: [], plays: [] });
				expect(seen.statistics.totals).toEqual({ mostPlayed: 0, longestAgo: 0, neverPlayed: 0, noPlayYet: 0 });
				expect(JSON.stringify(seen)).not.toContain(run);

				const game = martaRest.games.find(({ title }) => title === names.game);
				for (const [name, args] of [
					['spiel_lesen', { id: game.id }],
					['spiel_aendern', { id: game.id, title: 'Übernommen' }],
					['spiel_archivieren', { id: game.id }],
					['partie_eintragen', { gameId: game.id, requestId: `abnahme-${run}-jonas` }],
					['partien_auflisten', { gameId: game.id }],
					['partie_loeschen', { id: martaRest.plays[0].id }]
				] as const) {
					const reply = await tool(client, name, args);
					expect(reply.isError, name).toBe(true);
					expect(reply.text, name).toMatch(/gibt es nicht/);
					expect(reply.text, name).not.toContain(run);
				}
				// Martas Standort steht Jonas nicht zur Verfügung, auch nicht dem Import.
				const dry = await tool(client, 'spiele_importieren', { rows: [{ title: 'Fremd', location: names.cellar }] });
				expect(dry.data.rows).toMatchObject([{ status: 'error', message: expect.stringContaining('gibt es nicht') }]);
			}
		});
	} finally {
		await jonasClient.close();
		await jonasOAuth.close();
	}

	await test.step('Martas Daten sind danach unverändert', async () => {
		const after = await viaRest(martaKey);
		expect(after.games).toEqual(martaRest.games);
		expect(after.plays).toEqual(martaRest.plays);
		expect(after.locations).toEqual(martaRest.locations);
	});

	// ---------------------------------------------------------------- das Protokoll des Servers
	await test.step('das Protokoll nennt weder Schlüssel noch Tokens, Sitzungen, Mitspieler, Titel noch Notizen', async () => {
		// Nach Bytes schneiden, dann erst lesen: Der Anfang der Datei kann Umlaute enthalten, deren Länge in Zeichen
		// und Bytes nicht übereinstimmt.
		const log = (await readFile('.e2e-data/server.log')).subarray(logBefore).toString('utf8');
		// Es gibt Zeilen zu diesem Lauf, die Prüfung ist also nicht leer.
		expect(log).toMatch(/^mcp spiele_importieren$/m);
		expect(log).toMatch(/^mcp spiel_lesen not_found$/m);
		expect(log).toMatch(/^api (GET|POST|PATCH|DELETE) \S+ (200|201|404)/m);
		const secrets = [
			['Schlüssel von Marta', martaKey],
			['Schlüssel von Jonas', jonasKey],
			['Zugriffstoken von Marta', martaToken],
			['Zugriffstoken von Jonas', jonasToken],
			['Sitzung von Marta', martaSession],
			['Sitzung von Jonas', jonasSession]
		];
		for (const [what, value] of secrets) expect(log, what).not.toContain(value);
		// Alles Übrige trägt `run` oder beginnt wie Schlüssel und Tokens: Titel, Mitspieler, Notizen, Standorte.
		expect(log).not.toContain(run);
		expect(log).not.toContain('bsp_');
		expect(log).not.toMatch(/eyJ[\w-]{10,}/);
		expect(log).not.toMatch(/bearer/i);
		expect(log).not.toContain(CAMERA);
		for (const word of Object.values(names)) expect(log, word).not.toContain(word);
	});

	await martaContext.close();
	await jonasContext.close();
});
