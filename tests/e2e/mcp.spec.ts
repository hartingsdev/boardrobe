import { expect, test } from '../support/test';
import {
	app,
	connect,
	freshUser,
	keyFor,
	newGame,
	newLocation,
	restOk,
	unique
} from '../support/api';

// Die Konten dieser Datei heißen mcp-*; andere Dateien laufen parallel auf derselben Datenbank.
const READING = [
	'verbindung_pruefen',
	'spiele_suchen',
	'spiel_lesen',
	'standorte_auflisten',
	'mitspieler_auflisten',
	'partien_auflisten',
	'statistik'
];

interface Outcome {
	isError: boolean;
	text: string;
	data: any;
}

async function callAs(token: string, name: string, args: Record<string, unknown> = {}): Promise<Outcome> {
	const client = await connect(token);
	try {
		const result = await client.callTool({ name, arguments: args });
		const [content] = result.content as { type: string; text: string }[];
		const isError = result.isError === true;
		if (!isError) expect(result.structuredContent).toEqual(JSON.parse(content.text));
		return { isError, text: content.text, data: result.structuredContent };
	} finally {
		await client.close();
	}
}

const toolNames = async (token: string) => {
	const client = await connect(token);
	try {
		return (await client.listTools()).tools.map((tool) => tool.name);
	} finally {
		await client.close();
	}
};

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
	const user = freshUser('mcp-a');
	const a = keyFor(user);
	const location = await newLocation(a, 'Wohnzimmer');
	const game = await newGame(a, location, { title: 'Azul', minPlayers: 2, maxPlayers: 4 });
	const play = await restOk(a, 'POST', '/plays', { gameId: game.id, playedOn: '2026-01-15', newPlayers: ['Ben'] }, 201);
	fx = { a, aReadOnly: keyFor(user, true), b: keyFor(freshUser('mcp-b')), location, game: game.id, play: play.id };
	snapshot = await seen(a);
});

interface Row {
	tool: string;
	args: (f: Fixture) => Record<string, unknown>;
	write: boolean;
	/** Was das Konto b mit Nummern von a erlebt. */
	foreign: (outcome: Outcome) => void;
}

const notThere = (outcome: Outcome) => {
	expect(outcome.isError).toBe(true);
	expect(outcome.text).toMatch(/gibt es nicht/);
};
const empty = (key: string) => (outcome: Outcome) => {
	expect(outcome.isError).toBe(false);
	expect(outcome.data[key]).toEqual([]);
};

const ROWS: Row[] = [
	{ tool: 'verbindung_pruefen', args: () => ({}), write: false, foreign: (o) => expect(o.data.ok).toBe(true) },
	{ tool: 'spiele_suchen', args: () => ({}), write: false, foreign: (o) => expect(o.data).toEqual({ total: 0, games: [] }) },
	{ tool: 'spiel_lesen', args: (f) => ({ id: f.game }), write: false, foreign: notThere },
	{
		tool: 'spiel_anlegen',
		args: (f) => ({ title: 'Fremd', locationId: f.location }),
		write: true,
		foreign: notThere
	},
	{ tool: 'spiel_aendern', args: (f) => ({ id: f.game, note: 'fremd' }), write: true, foreign: notThere },
	{ tool: 'spiel_archivieren', args: (f) => ({ id: f.game }), write: true, foreign: notThere },
	{
		tool: 'spiel_wiederherstellen',
		args: (f) => ({ id: f.game, locationId: f.location }),
		write: true,
		foreign: notThere
	},
	{
		tool: 'vorher_gespielt_setzen',
		args: (f) => ({ ids: [f.game], value: true }),
		write: true,
		foreign: notThere
	},
	{
		tool: 'spiele_importieren',
		args: () => ({ probelauf: false, rows: [{ title: 'Fremd', location: 'Wohnzimmer' }] }),
		write: true,
		foreign: (o) => {
			expect(o.isError).toBe(false);
			expect(o.data.rows.map((row: { status: string }) => row.status)).toEqual(['error']);
		}
	},
	{ tool: 'standorte_auflisten', args: () => ({}), write: false, foreign: empty('locations') },
	{
		// Ein eigener Standort in b ist erlaubt; a bekommt ihn nicht (siehe unten).
		tool: 'standort_anlegen',
		args: () => ({ name: 'Nur bei b' }),
		write: true,
		foreign: (o) => expect(o.isError).toBe(false)
	},
	{ tool: 'mitspieler_auflisten', args: () => ({}), write: false, foreign: empty('players') },
	{
		tool: 'mitspieler_anlegen',
		args: () => ({ name: 'Nur bei b' }),
		write: true,
		foreign: (o) => expect(o.isError).toBe(false)
	},
	{
		tool: 'partien_auflisten',
		args: () => ({}),
		write: false,
		foreign: (o) => expect(o.data).toEqual({ plays: [], total: 0 })
	},
	{ tool: 'partie_eintragen', args: (f) => ({ gameId: f.game }), write: true, foreign: notThere },
	{ tool: 'partie_aendern', args: (f) => ({ id: f.play, note: 'fremd' }), write: true, foreign: notThere },
	{ tool: 'partie_loeschen', args: (f) => ({ id: f.play }), write: true, foreign: notThere },
	{
		tool: 'statistik',
		args: () => ({}),
		write: false,
		foreign: (o) => {
			for (const list of ['mostPlayed', 'longestAgo', 'neverPlayed', 'noPlayYet']) expect(o.data[list]).toEqual([]);
		}
	}
];

test('die Tabelle deckt jedes Werkzeug ab, das der Server anbietet', async () => {
	expect((await toolNames(fx.a)).sort()).toEqual(ROWS.map((row) => row.tool).sort());
	expect((await toolNames(fx.aReadOnly)).sort()).toEqual(READING.sort());
});

test.describe('Zugang je Werkzeug', () => {
	for (const row of ROWS) {
		test.describe(row.tool, () => {
			test('ohne Token ergibt 401', async () => {
				const response = await fetch(`${app}/mcp`, {
					method: 'POST',
					headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
					body: JSON.stringify({
						jsonrpc: '2.0',
						id: 1,
						method: 'tools/call',
						params: { name: row.tool, arguments: row.args(fx) }
					})
				});
				expect(response.status).toBe(401);
			});

			test('mit dem Token von b sind die Daten von a nicht zu sehen', async () => {
				row.foreign(await callAs(fx.b, row.tool, row.args(fx)));
			});

			test(row.write ? 'ein Nur-lesen-Schlüssel sieht es nicht und bekommt beim Aufruf einen Fehler' : 'ein Nur-lesen-Schlüssel darf es benutzen', async () => {
				const outcome = await callAs(fx.aReadOnly, row.tool, row.args(fx));
				if (row.write) {
					expect(await toolNames(fx.aReadOnly)).not.toContain(row.tool);
					expect(outcome.isError).toBe(true);
					expect(outcome.text).toContain('Dieser Zugang darf nur lesen');
					expect(outcome.text).toContain(row.tool);
				} else {
					expect(outcome.isError).toBe(false);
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

// Überschreiben oder löschen Daten; nur Anlegen, Importieren und Wiederherstellen tun das nicht.
const DESTRUCTIVE = [
	'spiel_aendern',
	'spiel_archivieren',
	'vorher_gespielt_setzen',
	'partie_aendern',
	'partie_loeschen'
];

test('lesende Werkzeuge tragen readOnlyHint, die überschreibenden und löschenden destructiveHint', async () => {
	const client = await connect(fx.a);
	try {
		const { tools } = await client.listTools();
		expect(tools).toHaveLength(ROWS.length);
		for (const tool of tools) {
			expect(tool.annotations?.readOnlyHint, tool.name).toBe(READING.includes(tool.name));
			if (!READING.includes(tool.name)) {
				expect(tool.annotations?.destructiveHint, tool.name).toBe(DESTRUCTIVE.includes(tool.name));
			}
		}
	} finally {
		await client.close();
	}
});

test('beide Listen der empfohlenen Spielerzahl gehen über MCP an, kommen zurück und lassen sich ändern', async () => {
	const location = await newLocation(fx.a);
	const created = await callAs(fx.a, 'spiel_anlegen', {
		title: 'Mit Empfehlung',
		locationId: location,
		minPlayers: 2,
		maxPlayers: 5,
		bestPlayers: [4, 3],
		poorPlayers: [2],
		estimated: ['bestPlayers']
	});
	expect(created.isError, created.text).toBe(false);
	expect(created.data).toMatchObject({ bestPlayers: [3, 4], poorPlayers: [2], estimated: ['bestPlayers'] });
	const id = created.data.id;
	const read = await callAs(fx.a, 'spiel_lesen', { id });
	expect(read.data).toEqual(created.data);
	const found = await callAs(fx.a, 'spiele_suchen', { text: 'Mit Empfehlung' });
	expect(found.data.games).toMatchObject([{ bestPlayers: [3, 4], poorPlayers: [2] }]);
	const changed = await callAs(fx.a, 'spiel_aendern', { id, bestPlayers: [], estimated: [] });
	expect(changed.data).toMatchObject({ bestPlayers: [], poorPlayers: [2], estimated: [] });
	const wrong = await callAs(fx.a, 'spiel_aendern', { id, poorPlayers: [9] });
	expect(wrong.isError).toBe(true);
	expect(wrong.text).toContain('höchstens 5');
	expect(wrong.text).toContain('(Angabe: poorPlayers)');
});

test('Daten sind über REST und MCP dieselben, und der Import läuft zuerst als Probelauf', async () => {
	const token = keyFor('mcp-flow');
	const name = unique('Importort');
	await newLocation(token, name);
	const title = unique('Aus dem Foto');
	const rows = [{ title, location: name, minPlayers: 2, estimated: ['minPlayers'] }];

	const dry = await callAs(token, 'spiele_importieren', { rows });
	expect(dry.data.dryRun).toBe(true);
	expect(dry.data.rows.map((row: { status: string }) => row.status)).toEqual(['created']);
	expect((await restOk(token, 'GET', `/games?text=${encodeURIComponent(title)}`)).games).toEqual([]);

	const real = await callAs(token, 'spiele_importieren', { rows, probelauf: false });
	expect(real.data.dryRun).toBe(false);
	const viaRest = (await restOk(token, 'GET', `/games?text=${encodeURIComponent(title)}`)).games;
	expect(viaRest).toHaveLength(1);
	expect(viaRest[0]).toMatchObject({ id: real.data.rows[0].gameId, estimated: ['minPlayers'] });

	const viaMcp = await callAs(token, 'spiel_lesen', { id: viaRest[0].id });
	expect(viaMcp.data).toEqual(viaRest[0]);
	const play = await callAs(token, 'partie_eintragen', { gameId: viaRest[0].id, requestId: unique('anfrage-xxxxxxxx') });
	expect((await restOk(token, 'GET', '/plays')).plays.map((p: { id: number }) => p.id)).toEqual([play.data.id]);
});

test('ungültige Eingaben und Fachfehler kommen als Werkzeugergebnis mit deutscher Meldung', async () => {
	const token = keyFor('mcp-flow');
	const location = await newLocation(token);
	for (const [name, args, message] of [
		['spiel_anlegen', { title: '', locationId: location }, 'Gib einen Titel ein.'],
		['spiel_anlegen', { title: 'X', locationId: location, unbekannt: 1 }, 'Unbekannte Angabe: unbekannt.'],
		['spiel_lesen', { id: 999999 }, 'Dieses Spiel gibt es nicht.'],
		['spiele_suchen', { limit: 501 }, 'Das Limit muss eine ganze Zahl von 1 bis 500 sein.'],
		['partie_eintragen', { gameId: 999999 }, 'Dieses Spiel gibt es nicht.'],
		['gibt_es_nicht', {}, 'Dieses Werkzeug gibt es nicht']
	] as const) {
		const outcome = await callAs(token, name, args);
		expect(outcome.isError, name).toBe(true);
		expect(outcome.text, name).toContain(message);
	}
});

test('spiele_suchen liefert kompakte Spiele mit Gesamtzahl und Limit', async () => {
	const token = keyFor('mcp-list');
	const location = await newLocation(token);
	const prefix = unique('Liste');
	for (let i = 1; i <= 5; i++) await newGame(token, location, { title: `${prefix} ${i}`, note: 'nicht kompakt', color: 2 });
	const result = await callAs(token, 'spiele_suchen', { text: prefix, limit: 3 });
	expect(result.data.total).toBe(5);
	expect(result.data.games).toHaveLength(3);
	expect(Object.keys(result.data.games[0]).sort()).toEqual([
		'bestPlayers',
		'complexity',
		'id',
		'locationId',
		'maxMinutes',
		'maxPlayers',
		'minMinutes',
		'minPlayers',
		'motif',
		'playedBefore',
		'poorPlayers',
		'tags',
		'title'
	]);
});
