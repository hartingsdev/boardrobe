import { expect, test } from '../support/test';
import {
	app,
	freshUser,
	keyFor,
	newGame,
	newLocation,
	rest,
	restOk,
	unique,
	withDb,
	type Reply
} from '../support/api';

// Die Konten dieser Datei heißen rest-*; andere Dateien laufen parallel auf derselben Datenbank.
const GAME_FIELDS = [
	'archivedAt',
	'bestPlayers',
	'color',
	'complexity',
	'estimated',
	'hasImage',
	'id',
	'locationId',
	'maxMinutes',
	'maxPlayers',
	'minMinutes',
	'minPlayers',
	'motif',
	'note',
	'playedBefore',
	'poorPlayers',
	'tags',
	'title'
];

interface Fixture {
	a: string;
	aReadOnly: string;
	b: string;
	location: number;
	game: number;
	play: number;
}

let fx: Fixture;
let snapshot: unknown;

/** Alles, was das Konto a sieht, in einer Form zum Vergleichen. */
async function seen(token: string) {
	return {
		games: (await restOk(token, 'GET', '/games')).games,
		archived: (await restOk(token, 'GET', '/games?archived=true')).games,
		locations: (await restOk(token, 'GET', '/locations')).locations,
		players: (await restOk(token, 'GET', '/players')).players,
		plays: (await restOk(token, 'GET', '/plays')).plays
	};
}

test.beforeAll(async () => {
	const user = freshUser('rest-a');
	const a = keyFor(user);
	const location = await newLocation(a, 'Wohnzimmer');
	const game = await newGame(a, location, {
		title: 'Azul',
		minPlayers: 2,
		maxPlayers: 4,
		minMinutes: 30,
		maxMinutes: 45,
		complexity: 'mittel',
		tags: ['Legespiel']
	});
	const player = await restOk(a, 'POST', '/players', { name: 'Ben' }, 201);
	const play = await restOk(
		a,
		'POST',
		'/plays',
		{ gameId: game.id, playedOn: '2026-01-15', playerIds: [player.id], requestId: 'rest-fixture-1' },
		201
	);
	fx = {
		a,
		aReadOnly: keyFor(user, true),
		b: keyFor(freshUser('rest-b')),
		location,
		game: game.id,
		play: play.id
	};
	snapshot = await seen(a);
});

interface Row {
	name: string;
	method: string;
	path: (f: Fixture) => string;
	body?: (f: Fixture) => unknown;
	write: boolean;
	/** Was das Konto b mit Nummern von a erlebt. */
	foreign: (reply: Reply) => void;
}

const notFound = (reply: Reply) => {
	expect(reply.status).toBe(404);
	expect(reply.body.error.code).toBe('not_found');
};
const emptyList = (key: string) => (reply: Reply) => {
	expect(reply.status).toBe(200);
	expect(reply.body[key]).toEqual([]);
};

const ROWS: Row[] = [
	{ name: 'GET /games', method: 'GET', path: () => '/games', write: false, foreign: emptyList('games') },
	{ name: 'GET /games/:id', method: 'GET', path: (f) => `/games/${f.game}`, write: false, foreign: notFound },
	{
		name: 'POST /games',
		method: 'POST',
		path: () => '/games',
		body: (f) => ({ title: 'Fremd', locationId: f.location }),
		write: true,
		foreign: notFound
	},
	{
		name: 'PATCH /games/:id',
		method: 'PATCH',
		path: (f) => `/games/${f.game}`,
		body: () => ({ note: 'fremd' }),
		write: true,
		foreign: notFound
	},
	{
		name: 'POST /games/:id/archive',
		method: 'POST',
		path: (f) => `/games/${f.game}/archive`,
		body: () => ({}),
		write: true,
		foreign: notFound
	},
	{
		name: 'POST /games/:id/restore',
		method: 'POST',
		path: (f) => `/games/${f.game}/restore`,
		body: (f) => ({ locationId: f.location }),
		write: true,
		foreign: notFound
	},
	{
		name: 'POST /games/played-before',
		method: 'POST',
		path: () => '/games/played-before',
		body: (f) => ({ ids: [f.game], value: true }),
		write: true,
		foreign: notFound
	},
	{
		// Der Standort von a ist für b kein Standort: die Zeile scheitert, nichts wird angelegt.
		name: 'POST /games/import',
		method: 'POST',
		path: () => '/games/import',
		body: () => ({ dryRun: false, rows: [{ title: 'Fremd', location: 'Wohnzimmer' }] }),
		write: true,
		foreign: (reply) => {
			expect(reply.status).toBe(200);
			expect(reply.body.rows.map((row: { status: string }) => row.status)).toEqual(['error']);
		}
	},
	{ name: 'GET /locations', method: 'GET', path: () => '/locations', write: false, foreign: emptyList('locations') },
	{
		// Ein eigener Standort in b ist erlaubt; a bekommt ihn nicht (siehe unten).
		name: 'POST /locations',
		method: 'POST',
		path: () => '/locations',
		body: () => ({ name: 'Nur bei b' }),
		write: true,
		foreign: (reply) => expect(reply.status).toBe(201)
	},
	{ name: 'GET /players', method: 'GET', path: () => '/players', write: false, foreign: emptyList('players') },
	{
		name: 'POST /players',
		method: 'POST',
		path: () => '/players',
		body: () => ({ name: 'Nur bei b' }),
		write: true,
		foreign: (reply) => expect(reply.status).toBe(201)
	},
	{
		name: 'GET /plays',
		method: 'GET',
		path: () => '/plays',
		write: false,
		foreign: (reply) => {
			emptyList('plays')(reply);
			expect(reply.body.total).toBe(0);
		}
	},
	{
		name: 'POST /plays',
		method: 'POST',
		path: () => '/plays',
		body: (f) => ({ gameId: f.game }),
		write: true,
		foreign: notFound
	},
	{
		name: 'PATCH /plays/:id',
		method: 'PATCH',
		path: (f) => `/plays/${f.play}`,
		body: () => ({ note: 'fremd' }),
		write: true,
		foreign: notFound
	},
	{
		name: 'DELETE /plays/:id',
		method: 'DELETE',
		path: (f) => `/plays/${f.play}`,
		write: true,
		foreign: notFound
	},
	{
		name: 'GET /statistics',
		method: 'GET',
		path: () => '/statistics',
		write: false,
		foreign: (reply) => {
			expect(reply.status).toBe(200);
			for (const list of ['mostPlayed', 'longestAgo', 'neverPlayed', 'noPlayYet']) {
				expect(reply.body[list]).toEqual([]);
			}
		}
	}
];

test.describe('Zugang je Route', () => {
	for (const row of ROWS) {
		test.describe(row.name, () => {
			test('ohne Token ergibt 401', async () => {
				const reply = await rest(null, row.method, row.path(fx), row.body?.(fx));
				expect(reply.status).toBe(401);
				expect(reply.body.error.code).toBe('unauthorized');
				expect(reply.headers.get('www-authenticate')).toBe('Bearer');
			});

			test('mit dem Token von b sind die Daten von a nicht zu sehen', async () => {
				row.foreign(await rest(fx.b, row.method, row.path(fx), row.body?.(fx)));
			});

			test(row.write ? 'ein Nur-lesen-Schlüssel bekommt 403' : 'ein Nur-lesen-Schlüssel darf lesen', async () => {
				const reply = await rest(fx.aReadOnly, row.method, row.path(fx), row.body?.(fx));
				if (row.write) {
					expect(reply.status).toBe(403);
					expect(reply.body.error.code).toBe('read_only');
				} else {
					expect(reply.status).toBe(200);
				}
			});
		});
	}

	test('nach allem ist an den Daten von a nichts verändert, und b hat nur Eigenes angelegt', async () => {
		expect(await seen(fx.a)).toEqual(snapshot);
		const locations = (await restOk(fx.b, 'GET', '/locations')).locations;
		expect(locations.map((l: { name: string }) => l.name)).toEqual(['Nur bei b']);
	});
});

test.describe('Fehlerformat', () => {
	test('400 invalid nennt Code, deutsche Meldung und Feld', async () => {
		const reply = await rest(fx.a, 'POST', '/games', { title: '', locationId: fx.location });
		expect(reply.status).toBe(400);
		expect(reply.body).toEqual({
			error: { code: 'invalid', message: 'Gib einen Titel ein.', field: 'title' }
		});
	});

	test('400 invalid auch für ungültiges JSON und fehlenden Body', async () => {
		const broken = await rest(fx.a, 'POST', '/games', '{"title":');
		expect(broken.status).toBe(400);
		expect(broken.body.error).toEqual({ code: 'invalid', message: 'Der Body ist kein gültiges JSON.' });
		const missing = await rest(fx.a, 'POST', '/games');
		expect(missing.status).toBe(400);
		expect(missing.body.error.code).toBe('invalid');
	});

	test('404 not_found, auch für eine Nummer, die keine ist', async () => {
		for (const path of ['/games/999999', '/games/abc', '/games/0', '/games/-1']) {
			const reply = await rest(fx.a, 'GET', path);
			expect(reply.status, path).toBe(404);
			expect(reply.body).toEqual({
				error: { code: 'not_found', message: 'Dieses Spiel gibt es nicht.' }
			});
		}
	});

	test('409 conflict nennt das Feld', async () => {
		const reply = await rest(fx.a, 'POST', '/locations', { name: 'wohnzimmer' });
		expect(reply.status).toBe(409);
		expect(reply.body.error).toMatchObject({ code: 'conflict', field: 'name' });
		expect(reply.body.error.message).toMatch(/Wohnzimmer|wohnzimmer/);
	});

	test('jede Antwort darf nicht zwischengespeichert werden und trägt keine CORS-Köpfe', async () => {
		for (const reply of [
			await rest(fx.a, 'GET', '/games'),
			await rest(fx.a, 'GET', '/games/999999'),
			await rest(null, 'GET', '/games')
		]) {
			expect(reply.headers.get('cache-control')).toBe('no-store');
			expect([...reply.headers.keys()].filter((name) => name.startsWith('access-control-'))).toEqual([]);
		}
	});
});

test.describe('Methoden', () => {
	for (const path of ['/games/1', '/locations/1']) {
		test(`DELETE ${path} ergibt 405 im Fehlerformat`, async () => {
			// Auch mit gültigem Schlüssel und für Daten von a: gelöscht wird nur in der Oberfläche.
			const id = path.startsWith('/games') ? fx.game : fx.location;
			const reply = await rest(fx.a, 'DELETE', path.replace('1', String(id)));
			expect(reply.status).toBe(405);
			expect(reply.body.error.code).toBe('method_not_allowed');
		});
	}

	test('DELETE /games/:id lässt das Spiel unberührt, und Allow nennt die erlaubten Methoden', async () => {
		const reply = await rest(fx.a, 'DELETE', `/games/${fx.game}`);
		expect(reply.headers.get('allow')).toBe('GET, HEAD, PATCH');
		expect((await restOk(fx.a, 'GET', `/games/${fx.game}`)).title).toBe('Azul');
	});

	test('eine Vorabfrage des Browsers (OPTIONS) bekommt keine Erlaubnis', async () => {
		const reply = await rest(fx.a, 'OPTIONS', '/games', undefined, {
			origin: 'https://evil.example',
			'access-control-request-method': 'POST',
			'access-control-request-headers': 'authorization'
		});
		expect(reply.status).toBe(405);
		expect([...reply.headers.keys()].filter((name) => name.startsWith('access-control-'))).toEqual([]);
	});

	test('eine fremde Herkunft wird auch mit gültigem Schlüssel abgewiesen', async () => {
		const reply = await rest(fx.a, 'GET', '/games', undefined, { origin: 'https://evil.example' });
		expect(reply.status).toBe(403);
		expect(reply.body.error.code).toBe('cross_origin');
	});

	test('die eigene Herkunft ist erlaubt', async () => {
		expect((await rest(fx.a, 'GET', '/games', undefined, { origin: app })).status).toBe(200);
	});

	test('ein Body über der Größengrenze des Servers (512 KB) ergibt 413 im Fehlerformat', async () => {
		const rows = Array.from({ length: 250 }, () => ({ title: 'x'.repeat(100), location: 'Regal', note: 'n'.repeat(2000) }));
		const body = JSON.stringify({ dryRun: true, rows });
		expect(Buffer.byteLength(body)).toBeGreaterThan(512 * 1024);
		const reply = await rest(fx.a, 'POST', '/games/import', body);
		expect(reply.status).toBe(413);
		expect(reply.body.error.code).toBe('too_large');
	});

	test('Anfragen mit Body oder POST brauchen content-type: application/json, sonst lehnt SvelteKit sie ab', async () => {
		// SvelteKit hält Anfragen ohne Inhaltstyp und mit Formular-Inhaltstyp für Formulare fremder Seiten.
		for (const contentType of [undefined, 'application/x-www-form-urlencoded']) {
			const headers: Record<string, string> = { authorization: `Bearer ${fx.a}` };
			if (contentType) headers['content-type'] = contentType;
			const response = await fetch(`${app}/api/v1/games/${fx.game}/archive`, {
				method: 'POST',
				headers
			});
			expect(response.status).toBe(403);
		}
		expect((await restOk(fx.a, 'GET', `/games/${fx.game}`)).archivedAt).toBeNull();
	});

	test('GET /games/played-before und /games/import gibt es nicht (nur POST)', async () => {
		for (const path of ['/games/played-before', '/games/import']) {
			const reply = await rest(fx.a, 'GET', path);
			expect(reply.status).toBe(405);
			expect(reply.headers.get('allow')).toBe('POST');
		}
	});
});

test('ein Sitzungscookie allein genügt für /api/v1 nicht', async ({ page }) => {
	await page.goto('/spiele');
	await page.getByRole('button', { name: 'anna' }).click();
	await expect(page).toHaveURL('/spiele');

	const read = await page.request.get('/api/v1/games');
	expect(read.status()).toBe(401);
	const write = await page.request.post('/api/v1/locations', {
		headers: { 'content-type': 'application/json' },
		data: { name: 'Per Cookie' }
	});
	expect(write.status()).toBe(401);
});

test('beide Listen der empfohlenen Spielerzahl gehen über REST an, ändern und kommen zurück', async () => {
	const location = await newLocation(fx.a);
	const game = await newGame(fx.a, location, {
		title: 'Mit Empfehlung',
		minPlayers: 2,
		maxPlayers: 5,
		bestPlayers: [4, 3, 4],
		poorPlayers: [2],
		estimated: ['bestPlayers', 'poorPlayers']
	});
	expect(Object.keys(game).sort()).toEqual(GAME_FIELDS);
	expect(game).toMatchObject({ bestPlayers: [3, 4], poorPlayers: [2], estimated: ['bestPlayers', 'poorPlayers'] });

	// Auch die Liste der Treffer trägt beide Listen, ohne dass es dafür einen Filter gibt.
	const list = await rest(fx.a, 'GET', '/games?text=Mit%20Empfehlung');
	expect(list.body.games).toMatchObject([{ bestPlayers: [3, 4], poorPlayers: [2] }]);
	expect((await rest(fx.a, 'GET', '/games?bestPlayers=3')).status).toBe(400);

	// Ändern, leeren und bestätigen („estimated: []“ gilt für beide Listen).
	const changed = await restOk(fx.a, 'PATCH', `/games/${game.id}`, { poorPlayers: [] });
	expect(changed).toMatchObject({ bestPlayers: [3, 4], poorPlayers: [], estimated: ['bestPlayers'] });
	expect(await restOk(fx.a, 'PATCH', `/games/${game.id}`, { estimated: [] })).toMatchObject({ estimated: [] });

	// Widersprüche nennen das Feld, das die Anfrage ändert.
	const both = await rest(fx.a, 'PATCH', `/games/${game.id}`, { poorPlayers: [3] });
	expect([both.status, both.body.error.field]).toEqual([400, 'poorPlayers']);
	const outside = await rest(fx.a, 'PATCH', `/games/${game.id}`, { maxPlayers: 3 });
	expect([outside.status, outside.body.error.field]).toEqual([400, 'maxPlayers']);
	expect(outside.body.error.message).toContain('die 4');
});

test.describe('Spiele', () => {
	test('anlegen, suchen, ändern, umziehen, archivieren, wiederherstellen', async () => {
		const token = keyFor('rest-flow');
		const first = await newLocation(token);
		const second = await newLocation(token);
		const title = unique('Flow');

		const created = await restOk(
			token,
			'POST',
			'/games',
			{
				title: `  ${title}  `,
				locationId: first,
				minPlayers: 2,
				maxPlayers: 4,
				minMinutes: 20,
				maxMinutes: 40,
				complexity: 'leicht',
				tags: ['Karten', 'karten', 'Familie'],
				motif: 'kessel',
				estimated: ['complexity', 'tags', 'maxPlayers']
			},
			201
		);
		expect(created).toMatchObject({
			title,
			locationId: first,
			complexity: 'leicht',
			tags: ['Karten', 'Familie'],
			motif: 'kessel',
			estimated: ['maxPlayers', 'complexity', 'tags'],
			archivedAt: null
		});
		expect(Object.keys(created).sort()).toEqual(GAME_FIELDS);

		const find = async (query: string) =>
			(await restOk(token, 'GET', `/games${query}`)).games.map((g: { id: number }) => g.id);
		const id = created.id;
		expect(await find(`?text=${encodeURIComponent(title.toUpperCase())}`)).toEqual([id]);
		expect(await find(`?locationId=${first}&players=3&maxMinutes=40&complexity=leicht&tag=familie`)).toEqual([id]);
		expect(await find(`?locationId=${second}`)).toEqual([]);
		expect(await find(`?locationId=${first}&players=5`)).toEqual([]);
		expect(await find(`?locationId=${first}&maxMinutes=30`)).toEqual([]);
		expect(await find(`?locationId=${first}&complexity=schwer`)).toEqual([]);
		expect(await find(`?locationId=${first}&archived=true`)).toEqual([]);

		// Umziehen und Schätzung bestätigen: ändert der Patch kein schätzbares Feld, ersetzt estimated die Liste.
		const moved = await restOk(token, 'PATCH', `/games/${id}`, { locationId: second, estimated: ['tags'] });
		expect(moved).toMatchObject({ locationId: second, estimated: ['tags'] });
		expect(await find(`?locationId=${second}`)).toEqual([id]);
		expect((await restOk(token, 'GET', `/games?locationId=${second}`)).games[0].motif).toBe('kessel');
		expect((await restOk(token, 'PATCH', `/games/${id}`, { motif: null })).motif).toBeNull();
		expect((await restOk(token, 'GET', `/games/${id}`)).locationId).toBe(second);

		// Archivieren behält den Standort; das Spiel steht dort nur nicht mehr im Regal.
		const archived = await restOk(token, 'POST', `/games/${id}/archive`, {});
		expect(archived.locationId).toBe(second);
		expect(archived.archivedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);
		expect(await find(`?locationId=${second}`)).toEqual([]);
		expect(await find(`?archived=true&locationId=${second}&text=${encodeURIComponent(title)}`)).toEqual([id]);

		// Ohne Angabe kehrt es an seinen alten Standort zurück, mit Standort zieht es um.
		const back = await restOk(token, 'POST', `/games/${id}/restore`, {});
		expect(back).toMatchObject({ locationId: second, archivedAt: null });
		// Ohne Body ist das Archivieren genauso gültig.
		const again = await rest(token, 'POST', `/games/${id}/archive`);
		expect(again.status).toBe(200);
		const restored = await restOk(token, 'POST', `/games/${id}/restore`, { locationId: first });
		expect(restored).toMatchObject({ locationId: first, archivedAt: null });
		expect(await find(`?locationId=${first}`)).toEqual([id]);

		const wrong = await rest(token, 'POST', `/games/${id}/restore`, { locationId: 'eins' });
		expect(wrong.status).toBe(400);
		expect(wrong.body.error.field).toBe('locationId');
	});

	test('Änderungen werden geprüft', async () => {
		const token = keyFor('rest-flow');
		const location = await newLocation(token);
		const game = await newGame(token, location, { minPlayers: 3 });
		for (const [patch, field] of [
			[{ maxPlayers: 2 }, 'maxPlayers'],
			[{ locationId: 999999 }, 'locationId'],
			[{ unbekannt: 1 }, 'unbekannt'],
			[{ motif: 'drache' }, 'motif'],
			[{ estimated: ['title'] }, 'estimated']
		] as const) {
			const reply = await rest(token, 'PATCH', `/games/${game.id}`, patch);
			expect(reply.status, JSON.stringify(patch)).toBe('locationId' in patch ? 404 : 400);
			expect(reply.body.error.field).toBe(field);
		}
	});

	test('„schon gespielt“ für mehrere Spiele, alles oder nichts', async () => {
		const token = keyFor('rest-flow');
		const location = await newLocation(token);
		const one = await newGame(token, location);
		const two = await newGame(token, location);
		expect(await restOk(token, 'POST', '/games/played-before', { ids: [one.id, two.id], value: true })).toEqual({
			updated: 2
		});
		expect((await restOk(token, 'GET', `/games/${one.id}`)).playedBefore).toBe(true);
		const partly = await rest(token, 'POST', '/games/played-before', { ids: [one.id, 999999], value: false });
		expect(partly.status).toBe(404);
		expect((await restOk(token, 'GET', `/games/${one.id}`)).playedBefore).toBe(true);
		const bad = await rest(token, 'POST', '/games/played-before', { ids: [one.id], value: 'ja' });
		expect(bad.status).toBe(400);
		expect(bad.body.error.field).toBe('value');
		const notNumbers = await rest(token, 'POST', '/games/played-before', { ids: [one.id, 'a'], value: true });
		expect(notNumbers.status).toBe(400);
		expect(notNumbers.body.error).toEqual({
			code: 'invalid',
			message: 'Die Spiele müssen als Liste von Nummern angegeben werden.',
			field: 'ids'
		});
		const extra = await rest(token, 'POST', '/games/played-before', { ids: [], value: null, mehr: 1 });
		expect(extra.status).toBe(400);
		expect(extra.body.error.field).toBe('mehr');
	});

	test('Suchfilter: unbekannte und falsche Angaben ergeben 400 mit dem Feld', async () => {
		const token = keyFor('rest-flow');
		for (const [query, field] of [
			['?bogus=1', 'bogus'],
			['?players=abc', 'players'],
			['?players=0', 'players'],
			['?maxMinutes=1.5', 'maxMinutes'],
			['?complexity=riesig', 'complexity'],
			['?archived=ja', 'archived'],
			['?players=2&players=3', 'players'],
			['?locationId=999999', 'locationId']
		]) {
			const reply = await rest(token, 'GET', `/games${query}`);
			expect(reply.status, query).toBe(query === '?locationId=999999' ? 404 : 400);
			expect(reply.body.error.field, query).toBe(field);
		}
		expect((await rest(token, 'GET', '/statistics?x=1')).status).toBe(400);
		expect((await rest(token, 'GET', '/locations?x=1')).status).toBe(400);
	});
});

test.describe('Sammelimport', () => {
	test('Probelauf zeigt das Ergebnis und legt nichts an, der echte Lauf legt an', async () => {
		const token = keyFor('rest-flow');
		const name = unique('Importort');
		await newLocation(token, name);
		const other = await newLocation(token);
		const title = unique('Import');
		const rows = [
			{ title, location: name, minPlayers: 2, estimated: ['minPlayers'] },
			{ title: `${title} Zwei`, location: name.toUpperCase() },
			{ title: '', location: name },
			{ title: 'Nirgends', location: 'Gibt es nicht' }
		];

		const dry = await restOk(token, 'POST', '/games/import', { dryRun: true, rows });
		expect(dry.dryRun).toBe(true);
		expect(dry.rows.map((row: { status: string }) => row.status)).toEqual(['created', 'created', 'error', 'error']);
		expect(dry.rows[0]).not.toHaveProperty('gameId');
		expect((await restOk(token, 'GET', `/games?text=${encodeURIComponent(title)}`)).games).toEqual([]);

		const real = await restOk(token, 'POST', '/games/import', { dryRun: false, rows });
		expect(real.dryRun).toBe(false);
		expect(real.rows.map((row: { status: string }) => row.status)).toEqual(['created', 'created', 'error', 'error']);
		const games = (await restOk(token, 'GET', `/games?text=${encodeURIComponent(title)}`)).games;
		expect(games.map((game: { id: number }) => game.id)).toEqual([real.rows[0].gameId, real.rows[1].gameId]);

		const again = await restOk(token, 'POST', '/games/import', {
			dryRun: false,
			rows: [rows[0], { title, location: (await restOk(token, 'GET', '/locations')).locations.find((l: { id: number }) => l.id === other).name }]
		});
		expect(again.rows.map((row: { status: string }) => row.status)).toEqual(['duplicate', 'created_elsewhere']);
	});

	test('der Probelauf ist ein Pflichtfeld, Form und Anzahl werden geprüft', async () => {
		const token = keyFor('rest-flow');
		const missing = await rest(token, 'POST', '/games/import', { rows: [] });
		expect(missing.status).toBe(400);
		expect(missing.body.error.field).toBe('dryRun');
		expect(missing.body.error.message).toBe('Der Probelauf muss ja oder nein sein.');
		expect((await rest(token, 'POST', '/games/import', { dryRun: true })).body.error.field).toBe('rows');
		expect((await rest(token, 'POST', '/games/import', { dryRun: true, rows: [], x: 1 })).body.error.field).toBe('x');
		const tooMany = await rest(token, 'POST', '/games/import', {
			dryRun: true,
			rows: Array.from({ length: 201 }, () => ({ title: 'A', location: 'B' }))
		});
		expect(tooMany.status).toBe(400);
		expect(tooMany.body.error.field).toBe('rows');
	});

	test('200 realistische Zeilen mit allen Angaben passen in die Größengrenze des Servers (512 KB)', async () => {
		const token = keyFor('rest-import');
		const place = unique('Großes Regal im Wohnzimmer');
		await newLocation(token, place);
		const note =
			'Gekauft auf der Spiel in Essen, Erweiterung fehlt noch. Die Schachtel ist an einer Ecke eingedrückt, ' +
			'die Regeln liegen auf Deutsch und Englisch bei. Gut zu zweit, mit mehr Leuten dauert es länger.';
		const rows = Array.from({ length: 200 }, (_, index) => ({
			title: `Die Siedler von Catan: Städte und Ritter, Ausgabe ${index + 1}`,
			location: place,
			minPlayers: 2,
			maxPlayers: 5,
			minMinutes: 45,
			maxMinutes: 90,
			complexity: 'mittel',
			tags: ['Familie', 'Handel', 'Aufbau', 'Würfeln', 'Verhandeln', 'Klassiker'],
			note,
			color: 8,
			motif: 'insel',
			playedBefore: true,
			bestPlayers: [3, 4],
			poorPlayers: [2],
			estimated: ['bestPlayers', 'poorPlayers', 'minMinutes', 'maxMinutes', 'complexity', 'tags']
		}));
		const bytes = Buffer.byteLength(JSON.stringify({ dryRun: true, rows }));
		// Der Adapter lehnt Bodys über 512 KB ab. Realistische Zeilen bleiben weit darunter, sind aber
		// nicht winzig.
		expect(bytes).toBeGreaterThan(100 * 1024);
		expect(bytes).toBeLessThan(256 * 1024);

		const dry = await rest(token, 'POST', '/games/import', { dryRun: true, rows });
		expect(dry.status).toBe(200);
		expect(dry.body.rows).toHaveLength(200);
		expect(new Set(dry.body.rows.map((row: { status: string }) => row.status))).toEqual(new Set(['created']));

		const real = await rest(token, 'POST', '/games/import', { dryRun: false, rows });
		expect(real.status).toBe(200);
		expect((await restOk(token, 'GET', '/games')).games).toHaveLength(200);
	});
});

test.describe('Standorte, Mitspieler und Partien', () => {
	test('Standorte und Mitspieler anlegen und auflisten', async () => {
		const token = keyFor('rest-people');
		const first = await restOk(token, 'POST', '/locations', { name: ' Regal ' }, 201);
		expect(first).toEqual({ id: expect.any(Number), name: 'Regal', isMain: true, gameCount: 0 });
		const second = await restOk(token, 'POST', '/locations', { name: 'Keller' }, 201);
		expect(second.isMain).toBe(false);
		await newGame(token, second.id);
		expect((await restOk(token, 'GET', '/locations')).locations).toEqual([first, { ...second, gameCount: 1 }]);

		const zoe = await restOk(token, 'POST', '/players', { name: 'Zoe' }, 201);
		const anna = await restOk(token, 'POST', '/players', { name: 'Änne' }, 201);
		expect(zoe).toEqual({ id: expect.any(Number), name: 'Zoe' });
		expect((await restOk(token, 'GET', '/players')).players).toEqual([anna, zoe]);
		expect((await rest(token, 'POST', '/players', { name: 'ZOE' })).status).toBe(409);
		for (const body of [{}, { name: 5 }, { name: 'x', extra: true }, []]) {
			const reply = await rest(token, 'POST', '/players', body);
			expect(reply.status, JSON.stringify(body)).toBe(400);
		}
	});

	test('Partien eintragen (wiederholbar), auflisten, ändern, löschen', async () => {
		const token = keyFor('rest-plays');
		const location = await newLocation(token);
		const game = await newGame(token, location);
		const other = await newGame(token, location);
		const requestId = unique('anfrage-xxxxxxxx');

		const created = await restOk(
			token,
			'POST',
			'/plays',
			{ gameId: game.id, playedOn: '2026-03-01', newPlayers: ['Mia', 'Tom'], note: 'Knapp', requestId },
			201
		);
		expect(created).toMatchObject({
			game: { id: game.id, title: game.title },
			playedOn: '2026-03-01',
			locationId: location,
			note: 'Knapp'
		});
		expect(created.players.map((p: { name: string }) => p.name)).toEqual(['Mia', 'Tom']);
		expect(created.locationName).toEqual(expect.any(String));

		const repeated = await restOk(token, 'POST', '/plays', { gameId: game.id, requestId }, 201);
		expect(repeated.id).toBe(created.id);
		expect((await restOk(token, 'GET', `/plays?gameId=${game.id}`)).plays).toHaveLength(1);

		await restOk(token, 'POST', '/plays', { gameId: other.id, playedOn: '2026-02-01' }, 201);
		const ids = async (query: string) =>
			(await restOk(token, 'GET', `/plays${query}`)).plays.map((p: { playedOn: string }) => p.playedOn);
		expect(await ids('')).toEqual(['2026-03-01', '2026-02-01']);
		expect(await ids('?from=2026-02-15')).toEqual(['2026-03-01']);
		expect(await ids('?to=2026-02-15')).toEqual(['2026-02-01']);
		expect(await ids('?limit=1')).toEqual(['2026-03-01']);
		expect(await ids(`?gameId=${other.id}`)).toEqual(['2026-02-01']);
		// total zählt alle passenden Partien, auch wenn limit die Liste kürzt.
		const total = async (query: string) => (await restOk(token, 'GET', `/plays${query}`)).total;
		expect(await total('')).toBe(2);
		expect(await total('?limit=1')).toBe(2);
		expect(await total('?from=2026-02-15&limit=1')).toBe(1);
		expect(await total(`?gameId=${game.id}`)).toBe(1);

		// Ohne locationId bleibt der Ort, mit null verschwindet er samt Namen.
		const edited = await restOk(token, 'PATCH', `/plays/${created.id}`, { note: null, playerIds: [] });
		expect(edited).toMatchObject({ note: null, players: [], locationId: location, locationName: created.locationName });
		const cleared = await restOk(token, 'PATCH', `/plays/${created.id}`, { locationId: null });
		expect(cleared).toMatchObject({ locationId: null, locationName: null });

		const response = await rest(token, 'DELETE', `/plays/${created.id}`);
		expect(response.status).toBe(204);
		expect(response.body).toBeNull();
		expect((await rest(token, 'DELETE', `/plays/${created.id}`)).status).toBe(404);
		expect(await ids('')).toEqual(['2026-02-01']);
		expect(await total('')).toBe(1);
	});

	test('GET /plays kürzt bei 100 und nennt in total alle Partien', async () => {
		const token = keyFor('rest-many-plays');
		const game = await newGame(token, await newLocation(token));
		for (let i = 0; i < 101; i++) await restOk(token, 'POST', '/plays', { gameId: game.id, playedOn: '2026-01-01' }, 201);
		const standard = await restOk(token, 'GET', '/plays');
		expect([standard.plays.length, standard.total]).toEqual([100, 101]);
		const all = await restOk(token, 'GET', '/plays?limit=500');
		expect([all.plays.length, all.total]).toEqual([101, 101]);
	});

	test('Partien werden geprüft', async () => {
		const token = keyFor('rest-plays');
		const game = await newGame(token, await newLocation(token));
		for (const [method, path, body, status, field] of [
			['POST', '/plays', { gameId: game.id, playedOn: '2999-01-01' }, 400, 'playedOn'],
			['POST', '/plays', { gameId: game.id, playedOn: '2026-02-30' }, 400, 'playedOn'],
			['POST', '/plays', { gameId: 999999 }, 404, 'gameId'],
			['POST', '/plays', { playerIds: [1] }, 400, 'gameId'],
			['POST', '/plays', { gameId: game.id, extra: 1 }, 400, 'extra'],
			['POST', '/plays', { gameId: game.id, playerIds: [999999] }, 404, 'playerIds'],
			['GET', '/plays?limit=501', undefined, 400, 'limit'],
			['GET', '/plays?from=gestern', undefined, 400, 'from'],
			['GET', '/plays?gameId=999999', undefined, 404, 'gameId'],
			['GET', '/plays?bogus=1', undefined, 400, 'bogus'],
			['PATCH', '/plays/999999', { note: 'x' }, 404, undefined]
		] as const) {
			const reply = await rest(token, method, path, body);
			expect(reply.status, `${method} ${path} ${JSON.stringify(body)}`).toBe(status);
			expect(reply.body.error.field).toBe(field);
		}
	});

	test('die Statistik nennt wie alle Spiele der Schnittstelle nur, ob es ein Bild gibt, nie dessen Kennung', async () => {
		const token = keyFor('rest-stats-bild');
		const location = await newLocation(token);
		const withPicture = await newGame(token, location, { title: 'Mit Bild' });
		const withoutPicture = await newGame(token, location, { title: 'Ohne Bild' });
		const unplayed = await newGame(token, location, { title: 'Ungespielt', playedBefore: false });
		const unmarked = await newGame(token, location, { title: 'Unmarkiert' });
		const imageId = 'a1b2c3d4'.repeat(4);
		withDb((db) => db.prepare('UPDATE games SET image_id = ? WHERE id IN (?, ?, ?)').run(imageId, withPicture.id, unplayed.id, unmarked.id));
		for (const game of [withPicture, withoutPicture]) {
			await restOk(token, 'POST', '/plays', { gameId: game.id, playedOn: '2026-01-01' }, 201);
		}

		const stats = await restOk(token, 'GET', '/statistics');
		expect(JSON.stringify(stats)).not.toContain(imageId);
		expect(JSON.stringify(stats)).not.toContain('imageId');
		const hasImage = (games: { id: number; hasImage: boolean }[]) => Object.fromEntries(games.map((game) => [game.id, game.hasImage]));
		expect(hasImage(stats.mostPlayed.map((entry: { game: any }) => entry.game))).toEqual({ [withPicture.id]: true, [withoutPicture.id]: false });
		expect(hasImage(stats.longestAgo.map((entry: { game: any }) => entry.game))).toEqual({ [withPicture.id]: true, [withoutPicture.id]: false });
		expect(hasImage(stats.neverPlayed)).toEqual({ [unplayed.id]: true });
		expect(hasImage(stats.noPlayYet)).toEqual({ [unmarked.id]: true });
		// Jedes Spiel der Statistik hat dieselben Felder wie in den Listen der Spiele.
		const listed = (await restOk(token, 'GET', '/games')).games.find((game: { id: number }) => game.id === withPicture.id);
		expect(stats.mostPlayed.find((entry: { game: { id: number } }) => entry.game.id === withPicture.id).game).toEqual(listed);
	});

	test('die Statistik liefert alle vier Listen', async () => {
		const token = keyFor('rest-stats');
		const location = await newLocation(token);
		const played = await newGame(token, location, { title: 'Gespielt' });
		const never = await newGame(token, location, { title: 'Nie', playedBefore: false });
		const unknown = await newGame(token, location, { title: 'Unbekannt' });
		await restOk(token, 'POST', '/plays', { gameId: played.id, playedOn: '2026-01-01' }, 201);
		await restOk(token, 'POST', '/plays', { gameId: played.id, playedOn: '2026-01-02' }, 201);

		const stats = await restOk(token, 'GET', '/statistics');
		expect(Object.keys(stats).sort()).toEqual(['longestAgo', 'mostPlayed', 'neverPlayed', 'noPlayYet', 'today']);
		expect(stats.today).toMatch(/^\d{4}-\d{2}-\d{2}$/);
		expect(stats.mostPlayed).toEqual([{ game: expect.objectContaining({ id: played.id }), count: 2, rank: 1 }]);
		expect(stats.longestAgo).toEqual([
			{ game: expect.objectContaining({ id: played.id }), lastPlayed: '2026-01-02', days: expect.any(Number), rank: 1 }
		]);
		expect(stats.neverPlayed.map((g: { id: number }) => g.id)).toEqual([never.id]);
		expect(stats.noPlayYet.map((g: { id: number }) => g.id)).toEqual([unknown.id]);
	});
});
