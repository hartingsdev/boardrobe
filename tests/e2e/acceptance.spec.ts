import { readFile } from 'node:fs/promises';
import type { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { expect, test, type BrowserContext, type Page } from '../support/test';
import { app, connect, provider, rest, restOk } from '../support/api';
import { tokensFor } from '../support/oidc';
import { CAMERA, photo } from '../support/pictures';

// Acceptance (“Done when”, points 1, 3 and 5 of the design): one person goes the whole way, in the interface and
// like an AI program; REST and MCP show the same data; a second person sees none of it anywhere; and
// the server's log mentions none of it.
//
// Both accounts really sign in through the test sign-in service. “marta” and “jonas” exist only for
// this test (OIDC_USERS in playwright.config.ts), so that no other test changes anything in their data.
// All texts that belong in data and therefore never in the log carry `run`; that way a single word is enough
// to check everywhere whether any of it is somewhere it must not be.

const run = Date.now().toString(36);
const names = {
	home: `Home ${run}`,
	cellar: `Cellar ${run}`,
	hall: `Hallway shelf ${run}`,
	game: `Acceptance game ${run}`,
	gameNote: `Note on the game ${run}`,
	player: `Zoë ${run}`,
	playNote: `Note on the play ${run}`,
	key: `Acceptance ${run}`,
	aiGame: `AI game one ${run}`,
	aiOther: `AI game two ${run}`,
	aiNote: `Note by the AI ${run}`
};

const phone = { width: 390, height: 844 };
const desktop = { width: 1280, height: 800 };
// With an open sheet the message is in the sheet, outside the live region (which has already spoken it).
const toast = (page: Page, text: string) => page.getByText(text, { exact: true }).first();

/** Signs in through the test sign-in service; afterwards the person is where they wanted to go. */
async function signIn(page: Page, user: string, path: string) {
	await page.goto(path);
	await expect(page).toHaveURL(new RegExp(`^${provider}/interaction/`));
	await page.getByRole('button', { name: user }).click();
	await expect(page).toHaveURL(path);
}

const nav = (page: Page, name: string) =>
	page.getByRole('navigation', { name: 'Sections' }).getByRole('link', { name });

/** Creates a key under “My stuff”, exactly like a human, and returns it. */
async function createKey(page: Page, name: string): Promise<string> {
	await nav(page, 'My stuff').click();
	await page.getByRole('main').getByRole('link', { name: 'Connect agent' }).click();
	const field = page.getByLabel('What is the key for?');
	// Already open for whoever has keys.
	if (!(await field.isVisible())) await page.getByRole('heading', { name: 'Your keys' }).click();
	await field.fill(name);
	await page.getByRole('button', { name: 'Create key' }).click();
	const shown = page.getByText(/^brb_[\w-]{43}$/);
	await expect(shown).toBeVisible();
	const secret = (await shown.textContent())!.trim();
	await page.getByRole('button', { name: 'Done' }).click();
	return secret;
}

interface Outcome {
	isError: boolean;
	text: string;
	data: any;
}

/** Calls a tool the way an AI program would. */
async function tool(client: Client, name: string, args: Record<string, unknown> = {}): Promise<Outcome> {
	const result = await client.callTool({ name, arguments: args });
	const [content] = result.content as { type: string; text: string }[];
	const isError = result.isError === true;
	if (!isError) expect(JSON.parse(content.text)).toEqual(result.structuredContent);
	return { isError, text: content.text, data: result.structuredContent };
}

/** Everything an access sees of the data, over REST (key), in a form that can be compared. */
async function viaRest(key: string) {
	return {
		games: (await restOk(key, 'GET', '/games')).games as any[],
		locations: (await restOk(key, 'GET', '/locations')).locations as any[],
		players: (await restOk(key, 'GET', '/players')).players as any[],
		plays: (await restOk(key, 'GET', '/plays')).plays as any[],
		statistics: await restOk(key, 'GET', '/statistics')
	};
}

/** The same over MCP. */
async function viaMcp(client: Client) {
	return {
		games: (await tool(client, 'search_games')).data.games as any[],
		locations: (await tool(client, 'list_locations')).data.locations as any[],
		players: (await tool(client, 'list_players')).data.players as any[],
		plays: (await tool(client, 'list_plays')).data.plays as any[],
		statistics: (await tool(client, 'get_stats')).data
	};
}

const sessionOf = async (context: BrowserContext) =>
	(await context.cookies(app)).find((cookie) => cookie.name === 'brb_session')!.value;

test('Acceptance: one way through the whole app, the same data over REST and MCP, nothing for the second account', async ({ browser }) => {
	test.setTimeout(180_000);
	const logBefore = (await readFile('.e2e-data/server.log')).length;

	// ---------------------------------------------------------------- Marta: the way on the phone
	const martaContext = await browser.newContext({ baseURL: app, viewport: phone });
	const marta = await martaContext.newPage();
	let gameId = 0;
	let imageUrl = '';
	let martaKey = '';

	await test.step('sign in, add a location and a game with a picture of its own', async () => {
		await signIn(marta, 'marta', '/games');
		// First start: location, then game.
		await marta.getByLabel('Name of the location').fill(names.home);
		await marta.getByRole('button', { name: 'Add location' }).click();
		await marta.getByRole('link', { name: 'Add game' }).click();
		await expect(marta).toHaveURL('/games/new');
		await marta.getByLabel('Title').fill(names.game);
		await marta.getByLabel('Minimum players').fill('2');
		await marta.getByLabel('Maximum players').fill('4');
		await marta.getByLabel('Maximum minutes').fill('45');
		await marta.getByLabel('Note', { exact: true }).fill(names.gameNote);
		await marta.getByLabel('Your own picture (optional)').setInputFiles({
			name: 'photo.jpg',
			mimeType: 'image/jpeg',
			buffer: await photo(1600, 1000, 6)
		});
		await marta.getByRole('button', { name: 'Add game' }).click();
		await expect(toast(marta, `“${names.game}” is now on the shelf.`)).toBeVisible();
		await expect(marta).toHaveURL(/\/games\/\d+$/);
		gameId = Number(new URL(marta.url()).pathname.split('/').at(-1));
	});

	await test.step('own picture: in the collection and on the game page, only in the own account', async () => {
		const box = marta.locator(`#game-${gameId} img`);
		await expect(box).toBeVisible();
		await expect.poll(() => box.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
		const detail = marta.getByRole('dialog', { name: names.game });
		const big = detail.getByRole('img', { name: `Your picture of “${names.game}”` });
		await expect(big).toBeVisible();
		imageUrl = (await big.getAttribute('src'))!;
		const reply = await marta.request.get(imageUrl);
		expect(reply.status()).toBe(200);
		expect(reply.headers()['content-type']).toBe('image/webp');
		// The server has re-encoded the picture: camera and place are no longer in it.
		expect((await reply.body()).includes(Buffer.from(CAMERA))).toBe(false);
	});

	await test.step('add a second location and move the game', async () => {
		await marta.keyboard.press('Escape');
		await nav(marta, 'My stuff').click();
		await marta.getByRole('main').getByRole('link', { name: 'Where your games are' }).click();
		await marta.getByLabel('New location').fill(names.cellar);
		await marta.getByRole('button', { name: 'Add location' }).click();
		await expect(toast(marta, `“${names.cellar}” has been added.`)).toBeVisible();

		await nav(marta, 'Games').click();
		await marta.getByRole('main').getByRole('link', { name: new RegExp(names.game) }).click();
		const detail = marta.getByRole('dialog', { name: names.game });
		await detail.getByRole('heading', { name: 'Location' }).click();
		await detail.getByRole('button', { name: names.cellar }).click();
		await expect(toast(marta, `“${names.game}” is now at ${names.cellar}`)).toBeVisible();
		await expect(detail.getByRole('button', { name: names.cellar })).toHaveAttribute('aria-pressed', 'true');
		await detail.getByRole('button', { name: names.home }).click();
		await expect(toast(marta, `“${names.game}” is no longer at ${names.home}`)).toBeVisible();
	});

	await test.step('log a play with a new player and a note', async () => {
		const detail = marta.getByRole('dialog', { name: names.game });
		await detail.getByRole('link', { name: 'Log a play' }).click();
		const sheet = marta.getByRole('dialog', { name: 'Log a play' });
		// The location of the play is the current one of the game.
		await expect(sheet.getByLabel('Location').locator('option:checked')).toHaveText(names.cellar);
		const group = sheet.getByRole('group', { name: 'Who played?' });
		await group.getByLabel('Guest with a name').fill(names.player);
		await group.getByRole('button', { name: 'Add' }).click();
		await group.getByRole('checkbox', { name: `${names.player} plays regularly` }).check();
		await sheet.getByLabel('Note (optional)').fill(names.playNote);
		await sheet.getByRole('button', { name: 'Log a play' }).click();
		await expect(toast(marta, 'Play logged')).toBeVisible();
		await expect(marta.getByRole('dialog', { name: names.game })).toContainText('1 play, rank 1 of 1');
	});

	await test.step('find the play again in the diary and in the stats', async () => {
		await marta.keyboard.press('Escape');
		await nav(marta, 'Diary').click();
		const entry = marta.getByRole('main').getByRole('listitem').filter({ hasText: names.game });
		await expect(entry).toContainText(names.player);
		await nav(marta, 'Stats').click();
		const most = marta.getByRole('region', { name: 'Most played' }).getByRole('listitem').filter({ hasText: names.game });
		await expect(most).toContainText('1 play');
		await expect(most).toContainText('Rank 1');
	});

	await test.step('create a key for AI and API', async () => {
		martaKey = await createKey(marta, names.key);
		expect(martaKey).toMatch(/^brb_/);
	});

	// ---------------------------------------------------------------- the same data over REST and MCP
	const martaClient = await connect(martaKey);
	const martaToken = (await tokensFor(provider, 'marta')).accessToken;
	const martaOAuth = await connect(martaToken);
	try {
		await test.step('REST, MCP with a key and MCP with a sign-in see the same data as the interface', async () => {
			const rested = await viaRest(martaKey);
			const cellar = rested.locations.find(({ name }) => name === names.cellar);
			expect(rested.locations.map(({ name }) => name)).toEqual([names.home, names.cellar]);
			expect(rested.games).toMatchObject([
				{ id: gameId, title: names.game, locationId: cellar.id, minPlayers: 2, maxPlayers: 4, maxMinutes: 45, note: names.gameNote, hasImage: true }
			]);
			// No interface gives away the id of the picture: it is only of use with the session of the app.
			expect(JSON.stringify(rested)).not.toContain(new URL(imageUrl, app).searchParams.get('v')!);
			expect(rested.players.map(({ name }) => name)).toEqual([names.player]);
			expect(rested.plays).toMatchObject([
				{ game: { id: gameId, title: names.game }, locationName: names.cellar, note: names.playNote, players: [{ name: names.player }] }
			]);
			expect(rested.statistics.mostPlayed).toMatchObject([{ game: { id: gameId }, count: 1, rank: 1 }]);

			// A search with the title in the address: if the log named addresses including the search text, the check of
			// the log below would catch it.
			const searched = (await restOk(martaKey, 'GET', `/games?text=${encodeURIComponent(names.game)}`)).games;
			expect(searched).toMatchObject([{ id: gameId, title: names.game }]);

			for (const client of [martaClient, martaOAuth]) {
				const seen = await viaMcp(client);
				expect(seen.locations).toEqual(rested.locations);
				expect(seen.players).toEqual(rested.players);
				expect(seen.plays).toEqual(rested.plays);
				expect(seen.games).toMatchObject([{ id: gameId, title: names.game, locationId: cellar.id }]);
				expect(seen.statistics.mostPlayed).toMatchObject([{ game: { id: gameId, title: names.game }, count: 1, rank: 1 }]);
				const read = await tool(client, 'get_game', { id: gameId });
				expect(read.data).toEqual(rested.games[0]);
			}
		});

		await test.step('bulk import as done by an AI: create a location, dry run, import with estimates and recommended player counts', async () => {
			const hall = (await tool(martaClient, 'create_location', { name: names.hall })).data;
			expect(hall).toMatchObject({ name: names.hall, isMain: false, gameCount: 0 });

			const estimated = ['minPlayers', 'maxPlayers', 'bestPlayers', 'poorPlayers', 'minMinutes', 'maxMinutes', 'complexity', 'categories'];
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
					complexity: 'medium',
					categories: ['Card game'],
					note: names.aiNote,
					estimated
				},
				{ title: names.aiOther, location: names.hall, minPlayers: 1, maxPlayers: 4, bestPlayers: [2], categories: ['Dice game'], estimated: ['minPlayers', 'maxPlayers', 'bestPlayers', 'categories'] },
				// The game already exists, but at the other location: created and reported.
				{ title: names.game, location: names.hall },
				{ title: `Without a location ${run}`, location: `No such place ${run}` },
				// The same title at the same location once more: a duplicate.
				{ title: names.aiGame.toUpperCase(), location: names.hall }
			];
			const before = (await tool(martaClient, 'search_games')).data.total;

			const dry = await tool(martaClient, 'import_games', { rows });
			expect(dry.data.dryRun).toBe(true);
			expect(dry.data.rows.map(({ status }: { status: string }) => status)).toEqual(['created', 'created', 'created_elsewhere', 'error', 'duplicate']);
			expect(dry.data.rows.every((row: object) => !('gameId' in row))).toBe(true);
			expect(dry.data.rows[3].message).toContain('doesn’t exist');
			// The dry run has saved nothing.
			expect((await tool(martaClient, 'search_games')).data.total).toBe(before);
			expect((await viaRest(martaKey)).games).toHaveLength(before);

			const real = await tool(martaClient, 'import_games', { rows, dryRun: false });
			expect(real.data.dryRun).toBe(false);
			expect(real.data.rows.map(({ status }: { status: string }) => status)).toEqual(['created', 'created', 'created_elsewhere', 'error', 'duplicate']);
			expect(real.data.rows.filter(({ gameId }: { gameId?: number }) => typeof gameId === 'number')).toHaveLength(3);

			// At the right location, with estimates and recommended player counts, the same for REST and MCP.
			const atHall = (await restOk(martaKey, 'GET', `/games?locationId=${hall.id}`)).games as any[];
			expect(atHall.map(({ title }) => title).sort()).toEqual([names.aiGame, names.aiOther, names.game].sort());
			const imported = atHall.find(({ title }) => title === names.aiGame);
			expect(imported).toMatchObject({ bestPlayers: [3, 4], poorPlayers: [2], minPlayers: 2, maxPlayers: 5, complexity: 'medium', locationId: hall.id });
			expect(imported.estimated).toEqual(estimated);
			const viaTool = await tool(martaOAuth, 'get_game', { id: imported.id });
			expect(viaTool.data).toEqual(imported);
			expect((await tool(martaClient, 'list_locations')).data.locations).toContainEqual({ ...hall, gameCount: 3 });
		});
	} finally {
		await martaClient.close();
		await martaOAuth.close();
	}

	await test.step('the imported games appear correctly on the phone, marked as estimated, and “Looks right” confirms them', async () => {
		await nav(marta, 'Games').click();
		const people = marta.getByRole('group', { name: 'How many players?' });
		await people.getByText('3', { exact: true }).click();
		const box = marta.getByRole('main').getByRole('link', { name: new RegExp(names.aiGame) });
		await expect(box).toContainText('Best with three');
		await expect(box).toContainText(names.hall);
		await box.click();
		const detail = marta.getByRole('dialog', { name: names.aiGame });
		await expect(detail).toContainText('Best with 3 or 4, not great with 2');
		await expect(detail.getByText('(estimated)')).toHaveCount(5);
		await detail.getByRole('button', { name: 'Looks right: Players' }).click();
		await expect(toast(marta, 'Players, Playing time, Complexity, Recommended player count: confirmed.')).toBeVisible();
		const confirmed = (await restOk(martaKey, 'GET', '/games')).games.find(({ title }: { title: string }) => title === names.aiGame);
		expect(confirmed.estimated).toEqual(['categories']);
	});

	const martaSession = await sessionOf(martaContext);
	const martaRest = await viaRest(martaKey);

	// ---------------------------------------------------------------- Jonas: the second account
	const jonasContext = await browser.newContext({ baseURL: app, viewport: desktop });
	const jonas = await jonasContext.newPage();
	let jonasKey = '';
	await signIn(jonas, 'jonas', '/games');
	const jonasSession = await sessionOf(jonasContext);
	expect(jonasSession).not.toBe(martaSession);

	await test.step('interface: nothing of Marta’s, neither in the sections nor at her addresses', async () => {
		await expect(jonas.getByLabel('Name of the location')).toBeVisible();
		for (const path of ['/games', '/diary', '/stats', '/more', '/more/locations', '/more/players', '/more/archive', '/more/access']) {
			await jonas.goto(path);
			await expect(jonas.getByRole('heading', { level: 1 })).toBeVisible();
			await jonas.waitForLoadState('networkidle');
			await expect(jonas.getByText(run), path).toHaveCount(0);
			expect(await jonas.content(), path).not.toContain(run);
		}
		await jonas.goto('/stats');
		await expect(jonas.getByText('Nothing to count yet')).toBeVisible();
		for (const path of [`/games/${gameId}`, `/games/${gameId}/edit`, `/diary/${martaRest.plays[0].id}`, imageUrl, `${imageUrl.replace('large', 'small')}`]) {
			const reply = await jonasContext.request.get(path);
			expect(reply.status(), path).toBe(404);
			expect(await reply.text(), path).not.toContain(run);
		}
		const exported = await jonasContext.request.get('/more/export/file');
		expect(exported.status()).toBe(200);
		expect(await exported.text()).not.toContain(run);
		// Marta, in contrast, sees her data in her export.
		expect(await (await martaContext.request.get('/more/export/file')).text()).toContain(names.game);
		jonasKey = await createKey(jonas, `Jonas’s key ${run}`);
	});

	const jonasToken = (await tokensFor(provider, 'jonas')).accessToken;
	const jonasClient = await connect(jonasKey);
	const jonasOAuth = await connect(jonasToken);
	try {
		await test.step('REST: empty, and other people’s ids do not exist (404, never “forbidden”)', async () => {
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
				['PATCH', `/games/${game.id}`, { title: 'Taken over' }],
				['POST', `/games/${game.id}/archive`, {}],
				['POST', `/plays`, { gameId: game.id }],
				['PATCH', `/plays/${play.id}`, { note: 'Taken over' }],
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

		await test.step('MCP with a key and with a sign-in: empty, and other people’s ids do not exist', async () => {
			for (const client of [jonasClient, jonasOAuth]) {
				const seen = await viaMcp(client);
				expect(seen).toMatchObject({ games: [], locations: [], players: [], plays: [] });
				expect(seen.statistics.totals).toEqual({ mostPlayed: 0, longestAgo: 0, neverPlayed: 0, noPlayYet: 0 });
				expect(JSON.stringify(seen)).not.toContain(run);

				const game = martaRest.games.find(({ title }) => title === names.game);
				for (const [name, args] of [
					['get_game', { id: game.id }],
					['update_game', { id: game.id, title: 'Taken over' }],
					['archive_game', { id: game.id }],
					['log_play', { gameId: game.id, requestId: `acceptance-${run}-jonas` }],
					['list_plays', { gameId: game.id }],
					['delete_play', { id: martaRest.plays[0].id }]
				] as const) {
					const reply = await tool(client, name, args);
					expect(reply.isError, name).toBe(true);
					expect(reply.text, name).toMatch(/doesn’t exist/);
					expect(reply.text, name).not.toContain(run);
				}
				// Marta's location is not available to Jonas, not even to the import.
				const dry = await tool(client, 'import_games', { rows: [{ title: 'Foreign', location: names.cellar }] });
				expect(dry.data.rows).toMatchObject([{ status: 'error', message: expect.stringContaining('doesn’t exist') }]);
			}
		});
	} finally {
		await jonasClient.close();
		await jonasOAuth.close();
	}

	await test.step('Marta’s data is unchanged afterwards', async () => {
		const after = await viaRest(martaKey);
		expect(after.games).toEqual(martaRest.games);
		expect(after.plays).toEqual(martaRest.plays);
		expect(after.locations).toEqual(martaRest.locations);
	});

	// ---------------------------------------------------------------- the server's log
	await test.step('the log names neither keys nor tokens, sessions, players, titles or notes', async () => {
		// Cut by bytes and only then read: the beginning of the file can contain letters whose length in characters
		// and bytes differs.
		const log = (await readFile('.e2e-data/server.log')).subarray(logBefore).toString('utf8');
		// There are lines about this run, so the check is not empty.
		expect(log).toMatch(/^mcp import_games$/m);
		expect(log).toMatch(/^mcp get_game not_found$/m);
		expect(log).toMatch(/^api (GET|POST|PATCH|DELETE) \S+ (200|201|404)/m);
		const secrets = [
			['Marta’s key', martaKey],
			['Jonas’s key', jonasKey],
			['Marta’s access token', martaToken],
			['Jonas’s access token', jonasToken],
			['Marta’s session', martaSession],
			['Jonas’s session', jonasSession]
		];
		for (const [what, value] of secrets) expect(log, what).not.toContain(value);
		// Everything else carries `run` or begins like keys and tokens: titles, players, notes, locations.
		expect(log).not.toContain(run);
		expect(log).not.toContain('brb_');
		expect(log).not.toMatch(/eyJ[\w-]{10,}/);
		expect(log).not.toMatch(/bearer/i);
		expect(log).not.toContain(CAMERA);
		for (const word of Object.values(names)) expect(log, word).not.toContain(word);
	});

	await martaContext.close();
	await jonasContext.close();
});
