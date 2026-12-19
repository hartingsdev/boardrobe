import { COLOR_NAMES } from '#lib/games/form.js';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { Caller } from '#lib/server/auth/bearer.js';
import { loadConfig } from '#lib/server/config.js';
import type { Database } from '#lib/server/db.js';
import { createGame } from '#lib/server/domain/games.js';
import { createLocation, deleteLocation } from '#lib/server/domain/locations.js';
import { createPlay } from '#lib/server/domain/plays.js';
import { buildMcpServer } from '#lib/server/mcp.js';
import { testDb } from '../support/db';

const config = loadConfig({
	ORIGIN: 'https://spiele.example.org',
	DATA_DIR: '/tmp/unused',
	BACKUP_DIR: '/tmp/unused',
	OIDC_ISSUER: 'https://id.example.org',
	OIDC_CLIENT_ID: 'client',
	OIDC_CLIENT_SECRET: 'geheim',
	SESSION_SECRET: 'x'.repeat(32)
});

const READING = [
	'verbindung_pruefen',
	'spiele_suchen',
	'spiel_lesen',
	'standorte_auflisten',
	'mitspieler_auflisten',
	'partien_auflisten',
	'statistik'
];
// Überschreiben oder löschen Daten; nur Anlegen, Importieren und Wiederherstellen tun das nicht.
const DESTRUCTIVE = [
	'spiel_aendern',
	'spiel_archivieren',
	'vorher_gespielt_setzen',
	'partie_aendern',
	'partie_loeschen'
];
const WRITING = [
	'spiel_anlegen',
	'spiel_aendern',
	'spiel_archivieren',
	'spiel_wiederherstellen',
	'vorher_gespielt_setzen',
	'spiele_importieren',
	'standort_anlegen',
	'mitspieler_anlegen',
	'partie_eintragen',
	'partie_aendern',
	'partie_loeschen'
];

let fixture: ReturnType<typeof testDb>;
let clients: Client[];
let info: ReturnType<typeof vi.spyOn>;
let error: ReturnType<typeof vi.spyOn>;

beforeEach(() => {
	fixture = testDb();
	clients = [];
	info = vi.spyOn(console, 'info').mockImplementation(() => {});
	error = vi.spyOn(console, 'error').mockImplementation(() => {});
});
afterEach(async () => {
	await Promise.all(clients.map((client) => client.close()));
	vi.restoreAllMocks();
});

/** Verbindet einen Client im selben Prozess mit dem Server für dieses Konto. */
async function connect(accountId: number, readOnly = false, db: Database = fixture.db) {
	const caller: Caller = { accountId, readOnly };
	const server = buildMcpServer(db, config, caller);
	const [clientSide, serverSide] = InMemoryTransport.createLinkedPair();
	await server.connect(serverSide);
	const client = new Client({ name: 'test', version: '1' });
	await client.connect(clientSide);
	clients.push(client);
	return client;
}

interface Result {
	isError: boolean;
	text: string;
	data: Record<string, unknown> | undefined;
	json: any;
}

async function call(client: Client, name: string, args: Record<string, unknown> = {}): Promise<Result> {
	const result = await client.callTool({ name, arguments: args });
	const [content] = result.content as { type: string; text: string }[];
	expect(content.type).toBe('text');
	const isError = result.isError === true;
	return {
		isError,
		text: content.text,
		data: result.structuredContent as Record<string, unknown> | undefined,
		json: isError ? undefined : JSON.parse(content.text)
	};
}

/** Wie `call`, erwartet aber Erfolg; der Text ist dann dasselbe JSON wie der strukturierte Inhalt. */
async function ok(client: Client, name: string, args: Record<string, unknown> = {}) {
	const result = await call(client, name, args);
	expect(result.isError, result.text).toBe(false);
	expect(result.data).toEqual(result.json);
	return result.json;
}

const place = (name = 'Wohnzimmer', account = fixture.a) => createLocation(fixture.db, account, name);
const game = (locationId: number, title: string, extra: object = {}, account = fixture.a) =>
	createGame(fixture.db, account, { title, locationId, ...extra });

describe('Werkzeugliste', () => {
	it('nennt für Schreibende alle Werkzeuge, für Nur-lesen-Zugänge nur die lesenden', async () => {
		const writer = await connect(fixture.a);
		expect((await writer.listTools()).tools.map((tool) => tool.name).sort()).toEqual(
			[...READING, ...WRITING].sort()
		);
		const reader = await connect(fixture.a, true);
		expect((await reader.listTools()).tools.map((tool) => tool.name).sort()).toEqual([...READING].sort());
	});

	it('kennzeichnet lesende Werkzeuge mit readOnlyHint und alle, die Daten überschreiben oder löschen, als zerstörend', async () => {
		const { tools } = await (await connect(fixture.a)).listTools();
		for (const tool of tools) {
			expect(tool.annotations?.readOnlyHint, tool.name).toBe(READING.includes(tool.name));
			expect(tool.annotations?.openWorldHint, tool.name).toBe(false);
			if (!READING.includes(tool.name)) {
				expect(tool.annotations?.destructiveHint, tool.name).toBe(DESTRUCTIVE.includes(tool.name));
			}
			expect(tool.title, tool.name).toMatch(/\S/);
			expect(tool.description, tool.name).toMatch(/[äöüß]|\b(der|die|das|und|oder|mit)\b/);
		}
	});

	it('beschreibt die Eingaben als JSON-Schema mit den Feldnamen der REST-Schnittstelle', async () => {
		const { tools } = await (await connect(fixture.a)).listTools();
		const schema = (name: string) =>
			tools.find((tool) => tool.name === name)!.inputSchema as {
				type: string;
				required?: string[];
				properties: Record<string, { default?: unknown; items?: { properties?: Record<string, unknown> } }>;
				additionalProperties?: boolean;
			};
		for (const tool of tools) expect(schema(tool.name).type).toBe('object');
		expect(schema('spiel_anlegen').required?.sort()).toEqual(['locationId', 'title']);
		expect(Object.keys(schema('spiel_anlegen').properties).sort()).toEqual(
			['bestPlayers', 'color', 'complexity', 'estimated', 'locationId', 'maxMinutes', 'maxPlayers', 'minMinutes', 'minPlayers', 'motif', 'note', 'playedBefore', 'poorPlayers', 'tags', 'title']
		);
		expect(schema('spiel_aendern').required).toEqual(['id']);
		expect(schema('spiel_aendern').properties).toHaveProperty('locationId');
		expect(schema('spiele_suchen').properties).toHaveProperty('limit');
		expect(Object.keys(schema('partie_aendern').properties)).not.toContain('requestId');
		expect(schema('partie_eintragen').properties).toHaveProperty('requestId');
		// Der Probelauf ist vorbelegt, und die Zeilen beschreiben `location` statt `locationId`.
		const rows = schema('spiele_importieren').properties.rows;
		expect(schema('spiele_importieren').properties.probelauf.default).toBe(true);
		expect(schema('spiele_importieren').required).toEqual(['rows']);
		expect(Object.keys(rows.items?.properties ?? {})).toContain('location');
		expect(Object.keys(rows.items?.properties ?? {})).not.toContain('locationId');
		expect(Object.keys(rows.items?.properties ?? {})).toEqual(expect.arrayContaining(['bestPlayers', 'poorPlayers']));
		expect(Object.keys(schema('spiel_aendern').properties)).toEqual(expect.arrayContaining(['bestPlayers', 'poorPlayers']));
		const lists = schema('spiel_anlegen').properties.bestPlayers as { type?: string; items?: { type?: string } };
		expect([lists.type, lists.items?.type]).toEqual(['array', 'integer']);
	});

	it('erklärt in den Beschreibungen, worauf es ankommt', async () => {
		const { tools } = await (await connect(fixture.a)).listTools();
		const text = (name: string) => tools.find((tool) => tool.name === name)!.description!;
		// Ablauf des Imports: Titel lesen, Schätzungen nennen, Probelauf zeigen, nach Zustimmung importieren.
		for (const word of ['Foto', 'estimated', 'Probelauf', 'Zustimmung', 'status', 'created_elsewhere', 'duplicate', 'location']) {
			expect(text('spiele_importieren'), word).toContain(word);
		}
		expect(text('spiele_importieren')).toContain('500 KB');
		expect(text('spiel_aendern')).toMatch(/estimated[^]*geschätzt/);
		// Was „null leert das Feld“ nicht gilt: Titel, Standort, Schlagwörter (mit []) und estimated.
		expect(text('spiel_aendern')).toMatch(/null[^]*leert/);
		expect(text('spiel_aendern')).toMatch(/Ausnahmen[^]*title[^]*locationId[^]*tags[^]*\[\][^]*estimated/);
		expect(text('spiele_suchen')).toMatch(/bestPlayers[^]*poorPlayers/);
		expect(text('spiel_lesen')).toMatch(/bestPlayers[^]*poorPlayers/);
		// Archivieren behält den Standort; nur das Löschen des Standorts leert ihn.
		expect(text('spiel_archivieren')).toMatch(/behält[^]*Standort/);
		expect(text('spiel_archivieren')).not.toMatch(/verliert/);
		expect(text('spiel_wiederherstellen')).toMatch(/alten Standort/);
		expect(text('partien_auflisten')).toMatch(/total[^]*limit|limit[^]*total/);
		expect(text('spiel_anlegen')).toContain('estimated');
		expect(text('partie_aendern')).toMatch(/locationId[^]*weglassen/);
		expect(text('partie_aendern')).toContain('null');
		expect(text('partie_eintragen')).toContain('requestId');
		expect(text('spiele_suchen')).toMatch(/limit/);
		expect(text('statistik')).toContain('mostPlayed');
	});

	it('bittet um das Motiv, das am besten zum Thema passt, und ums Weglassen, wenn keines passt', async () => {
		const { tools } = await (await connect(fixture.a)).listTools();
		for (const name of ['spiel_anlegen', 'spiel_aendern', 'spiele_importieren']) {
			const tool = tools.find((entry) => entry.name === name)!;
			expect(tool.description, name).toMatch(/motif[^]*am besten zum Thema[^]*passt[^]*weg[^]*keines passt/);
			expect(JSON.stringify(tool.inputSchema), name).toContain('"edelstein"');
			// Auch die Farbnummern sagen für sich nichts.
			for (const [index, color] of COLOR_NAMES.entries()) expect(tool.description, name).toContain(`${index + 1} ${color}`);
		}
	});

	it('erklärt die empfohlene Spielerzahl mit einem Beispiel und bittet um beide Listen, soweit die KI sie kennt', async () => {
		const { tools } = await (await connect(fixture.a)).listTools();
		const text = (name: string) => tools.find((tool) => tool.name === name)!.description!;
		// Die Schachtel erlaubt eine Spielerzahl; die Listen sagen, wie gut das Spiel mit ihr läuft.
		const create = text('spiel_anlegen');
		expect(create).toMatch(/minPlayers[^]*maxPlayers[^]*Schachtel[^]*erlaubt/);
		expect(create).toMatch(/bestPlayers[^]*am besten/);
		expect(create).toMatch(/poorPlayers[^]*eher nicht/);
		expect(create).toContain('minPlayers 2, maxPlayers 5, bestPlayers [3, 4], poorPlayers [2]');
		expect(create).toMatch(/innerhalb[^]*minPlayers[^]*maxPlayers/);
		expect(create).toMatch(/keine Zahl[^]*beiden Listen/i);
		for (const name of ['spiel_anlegen', 'spiel_aendern', 'spiele_importieren']) {
			expect(text(name), name).toMatch(/bestPlayers[^]*poorPlayers/);
			expect(text(name), name).toMatch(/nur[^]*(soweit|wenn)[^]*(kennst|weißt)/);
			expect(text(name), name).toMatch(/estimated[^]*bestPlayers|bestPlayers[^]*estimated/);
		}
		// Das Beispiel steht nur einmal.
		expect(tools.filter((tool) => tool.description!.includes('bestPlayers [3, 4]'))).toHaveLength(1);
		expect(text('spiel_aendern')).toMatch(/bestPlayers und poorPlayers leerst du mit \[\]/);
	});
});

describe('Nur-lesen-Zugang', () => {
	it.each(WRITING)('lehnt %s mit einer deutschen Meldung ab und ändert nichts', async (name) => {
		const reader = await connect(fixture.a, true);
		const where = place();
		const target = game(where, 'Azul');
		const before = JSON.stringify(
			fixture.db.prepare('SELECT * FROM games ORDER BY id').all()
		);
		const result = await call(reader, name, { id: target.id, title: 'Neu', locationId: where, name: 'X', rows: [], ids: [], value: true, gameId: target.id });
		expect(result.isError).toBe(true);
		expect(result.text).toBe(
			`Dieser Zugang darf nur lesen. Das Werkzeug ${name} ändert Daten und steht darum nicht zur Verfügung.`
		);
		expect(JSON.stringify(fixture.db.prepare('SELECT * FROM games ORDER BY id').all())).toBe(before);
		expect(fixture.db.prepare('SELECT COUNT(*) AS n FROM plays').get()).toEqual({ n: 0 });
		expect(fixture.db.prepare('SELECT COUNT(*) AS n FROM players').get()).toEqual({ n: 0 });
	});

	it('lässt die lesenden Werkzeuge arbeiten', async () => {
		const reader = await connect(fixture.a, true);
		game(place(), 'Azul');
		expect((await ok(reader, 'spiele_suchen')).total).toBe(1);
		expect((await ok(reader, 'verbindung_pruefen')).schreiben).toBe(false);
	});

	it('meldet ein Werkzeug, das es nicht gibt, anders', async () => {
		const reader = await connect(fixture.a, true);
		const result = await call(reader, 'gibt_es_nicht');
		expect(result).toMatchObject({ isError: true, text: 'Dieses Werkzeug gibt es nicht: gibt_es_nicht.' });
	});
});

describe('Fehler', () => {
	it('kommen als Werkzeugergebnis mit isError und deutscher Meldung, nie als Protokollfehler', async () => {
		const client = await connect(fixture.a);
		const where = place();
		const missing = await call(client, 'spiel_lesen', { id: 999999 });
		expect(missing).toMatchObject({ isError: true, text: 'Dieses Spiel gibt es nicht.' });
		const invalid = await call(client, 'spiel_anlegen', { title: '', locationId: where });
		expect(invalid).toMatchObject({ isError: true });
		expect(invalid.text).toBe('Gib einen Titel ein. (Angabe: title)');
		const conflict = await call(client, 'standort_anlegen', { name: 'wohnzimmer' });
		expect(conflict.isError).toBe(true);
		expect(conflict.text).toContain('Es gibt schon einen Standort');
		const foreign = await call(client, 'spiel_anlegen', { title: 'X', locationId: 999999 });
		expect(foreign).toMatchObject({ isError: true, text: 'Diesen Standort gibt es nicht. (Angabe: locationId)' });
	});

	it('prüfen Argumente streng und auf Deutsch', async () => {
		const client = await connect(fixture.a);
		const where = place();
		const cases: [string, Record<string, unknown>, string][] = [
			['spiel_anlegen', { title: 'A', locationId: where, unbekannt: 1 }, 'Unbekannte Angabe: unbekannt.'],
			['spiel_anlegen', { title: 'A', locationId: 'eins' }, 'Wähle einen Standort.'],
			['spiel_lesen', {}, 'Wähle ein Spiel.'],
			['spiel_lesen', { id: 1, extra: true }, 'Unbekannte Angabe: extra.'],
			['spiel_aendern', { id: 'x' }, 'Wähle ein Spiel.'],
			['spiele_suchen', { limit: 0 }, 'Das Limit muss eine ganze Zahl von 1 bis 500 sein.'],
			['spiele_suchen', { limit: 501 }, 'Das Limit muss eine ganze Zahl von 1 bis 500 sein.'],
			['spiele_suchen', { players: 'vier' }, 'Die Spielerzahl muss eine ganze Zahl von 1 bis 99 sein.'],
			['spiele_importieren', { rows: 'viele' }, 'Die Spiele müssen als Liste angegeben werden.'],
			['spiele_importieren', { rows: [], probelauf: 'ja' }, 'Der Probelauf muss ja oder nein sein.'],
			['spiele_importieren', {}, 'Die Spiele müssen als Liste angegeben werden.'],
			['standort_anlegen', {}, 'Gib einen Namen ein.'],
			['partie_eintragen', { gameId: 1, playedOn: 'gestern' }, 'Das Datum muss ein gültiger Tag im Format JJJJ-MM-TT sein.'],
			['statistik', { limit: 'viele' }, 'Das Limit muss eine ganze Zahl von 1 bis 500 sein.'],
			['standorte_auflisten', { x: 1 }, 'Unbekannte Angabe: x.']
		];
		for (const [name, args, message] of cases) {
			const result = await call(client, name, args);
			expect(result.isError, `${name} ${JSON.stringify(args)}`).toBe(true);
			expect(result.text, name).toContain(message);
			expect(result.text, name).not.toMatch(/Input validation|Invalid|expected/);
		}
	});

	it('melden unerwartete Fehler neutral und protokollieren nur den Namen', async () => {
		const client = await connect(fixture.a);
		class SqliteError extends Error {
			constructor(message: string) {
				super(message);
				this.name = 'SqliteError';
			}
		}
		vi.spyOn(fixture.db, 'prepare').mockImplementation(() => {
			throw new SqliteError('Geheimnis: Anna, Azul');
		});
		const result = await call(client, 'standorte_auflisten');
		expect(result).toMatchObject({
			isError: true,
			text: 'Etwas ist schiefgegangen. Bitte versuche es später noch einmal.'
		});
		expect(error.mock.calls).toEqual([['mcp standorte_auflisten internal SqliteError']]);
		expect(JSON.stringify([...info.mock.calls, ...error.mock.calls])).not.toMatch(/Geheimnis|Anna|Azul/);
	});

	it('protokollieren Werkzeug und Ergebnis, nie Eingaben oder Namen', async () => {
		const client = await connect(fixture.a);
		place('Geheimort');
		await call(client, 'standorte_auflisten');
		await call(client, 'spiel_lesen', { id: 4242 });
		await call(client, 'standort_anlegen', { name: 'Geheimort' });
		await call(client, 'spiel_anlegen', { title: '' });
		expect(info.mock.calls).toEqual([
			['mcp standorte_auflisten'],
			['mcp spiel_lesen not_found'],
			['mcp standort_anlegen conflict'],
			['mcp spiel_anlegen invalid']
		]);
	});
});

describe('Konten', () => {
	it('trennen: das Konto b sieht nichts von a und ändert nichts', async () => {
		const where = place();
		const target = game(where, 'Azul');
		const a = await connect(fixture.a);
		const b = await connect(fixture.b);
		const play = await ok(a, 'partie_eintragen', { gameId: target.id, playedOn: '2026-01-01' });

		for (const [name, args] of [
			['spiel_lesen', { id: target.id }],
			['spiel_aendern', { id: target.id, note: 'fremd' }],
			['spiel_archivieren', { id: target.id }],
			['spiel_wiederherstellen', { id: target.id, locationId: where }],
			['vorher_gespielt_setzen', { ids: [target.id], value: true }],
			['partie_eintragen', { gameId: target.id }],
			['partie_aendern', { id: play.id, note: 'fremd' }],
			['partie_loeschen', { id: play.id }],
			['partien_auflisten', { gameId: target.id }],
			['spiel_anlegen', { title: 'Fremd', locationId: where }]
		] as [string, Record<string, unknown>][]) {
			const result = await call(b, name, args);
			expect(result.isError, name).toBe(true);
			expect(result.text, name).toMatch(/gibt es nicht/);
		}
		const lists = [
			await ok(b, 'spiele_suchen'),
			await ok(b, 'standorte_auflisten'),
			await ok(b, 'mitspieler_auflisten'),
			await ok(b, 'partien_auflisten'),
			await ok(b, 'statistik')
		];
		expect(lists[0]).toEqual({ total: 0, games: [] });
		expect(lists[1]).toEqual({ locations: [] });
		expect(lists[2]).toEqual({ players: [] });
		expect(lists[3]).toEqual({ plays: [], total: 0 });
		expect(lists[4]).toMatchObject({ mostPlayed: [], longestAgo: [], neverPlayed: [], noPlayYet: [] });

		const imported = await ok(b, 'spiele_importieren', {
			probelauf: false,
			rows: [{ title: 'Fremd', location: 'Wohnzimmer' }]
		});
		expect(imported.rows.map((row: { status: string }) => row.status)).toEqual(['error']);
		expect(fixture.db.prepare('SELECT COUNT(*) AS n FROM games').get()).toEqual({ n: 1 });
		expect((await ok(a, 'spiel_lesen', { id: target.id })).note).toBeNull();
	});
});

describe('Spiele', () => {
	it('spiele_suchen liefert kompakte Spiele mit Gesamtzahl und kennt alle Filter', async () => {
		const client = await connect(fixture.a);
		const wohn = place('Wohnzimmer');
		const keller = place('Keller');
		const azul = game(wohn, 'Azul', {
			minPlayers: 2,
			maxPlayers: 4,
			bestPlayers: [3, 4],
			poorPlayers: [2],
			maxMinutes: 45,
			complexity: 'mittel',
			tags: ['Legespiel'],
			note: 'Notiz',
			color: 2,
			motif: 'fliesen',
			playedBefore: true,
			estimated: ['complexity', 'bestPlayers']
		});
		game(keller, 'Catan', { minPlayers: 3, maxPlayers: 4, maxMinutes: 90, complexity: 'schwer' });

		const all = await ok(client, 'spiele_suchen');
		expect(all.total).toBe(2);
		expect(all.games).toEqual([
			{
				id: azul.id,
				title: 'Azul',
				locationId: wohn,
				minPlayers: 2,
				maxPlayers: 4,
				bestPlayers: [3, 4],
				poorPlayers: [2],
				minMinutes: null,
				maxMinutes: 45,
				complexity: 'mittel',
				tags: ['Legespiel'],
				motif: 'fliesen',
				playedBefore: true
			},
			expect.objectContaining({ title: 'Catan', bestPlayers: [], poorPlayers: [] })
		]);
		const titles = async (args: Record<string, unknown>) =>
			(await ok(client, 'spiele_suchen', args)).games.map((g: { title: string }) => g.title);
		expect(await titles({ text: 'aZ' })).toEqual(['Azul']);
		expect(await titles({ locationId: keller })).toEqual(['Catan']);
		expect(await titles({ players: 2 })).toEqual(['Azul']);
		// Die Listen sind kein Filter: Die Empfehlung ändert die Auswahl nicht.
		expect(await titles({ players: 3 })).toEqual(['Azul', 'Catan']);
		const rejected = await call(client, 'spiele_suchen', { bestPlayers: 3 });
		expect(rejected.isError).toBe(true);
		expect(await titles({ maxMinutes: 60 })).toEqual(['Azul']);
		expect(await titles({ complexity: 'schwer' })).toEqual(['Catan']);
		expect(await titles({ tag: 'legespiel' })).toEqual(['Azul']);
		expect(await titles({ archived: true })).toEqual([]);
	});

	it('spiele_suchen begrenzt die Liste (Standard 200, höchstens 500) und nennt die Gesamtzahl', async () => {
		const client = await connect(fixture.a);
		const where = place();
		fixture.db.transaction(() => {
			for (let i = 0; i < 520; i++) game(where, `Spiel ${String(i).padStart(3, '0')}`);
		})();

		const standard = await ok(client, 'spiele_suchen');
		expect(standard.total).toBe(520);
		expect(standard.games).toHaveLength(200);
		expect(standard.games[0].title).toBe('Spiel 000');
		const few = await ok(client, 'spiele_suchen', { limit: 3 });
		expect([few.total, few.games.length]).toEqual([520, 3]);
		const most = await ok(client, 'spiele_suchen', { limit: 500 });
		expect([most.total, most.games.length]).toEqual([520, 500]);
		const filtered = await ok(client, 'spiele_suchen', { text: 'Spiel 51', limit: 5 });
		expect([filtered.total, filtered.games.length]).toEqual([10, 5]);
	});

	it('speichert das Motiv beim Anlegen, Ändern und Importieren, leert es mit null und nennt bei Fehlern die erlaubten', async () => {
		const client = await connect(fixture.a);
		const locationId = place('Regal');
		const created = await ok(client, 'spiel_anlegen', { title: 'Quacksalber', locationId, motif: 'kessel' });
		expect(created.motif).toBe('kessel');
		expect((await ok(client, 'spiel_lesen', { id: created.id })).motif).toBe('kessel');
		expect((await ok(client, 'spiele_suchen')).games[0].motif).toBe('kessel');
		expect((await ok(client, 'spiel_aendern', { id: created.id, motif: 'mond' })).motif).toBe('mond');
		expect((await ok(client, 'spiel_aendern', { id: created.id, motif: null })).motif).toBeNull();
		const imported = await ok(client, 'spiele_importieren', {
			probelauf: false,
			rows: [{ title: 'Azul', location: 'Regal', motif: 'fliesen' }]
		});
		expect((await ok(client, 'spiel_lesen', { id: imported.rows[0].gameId })).motif).toBe('fliesen');
		const rejected = await call(client, 'spiel_aendern', { id: created.id, motif: 'drache' });
		expect(rejected.isError).toBe(true);
		expect(rejected.text).toMatch(/berge[^]*zug[^]*Angabe: motif/);
	});

	it('spiel_lesen liefert das ganze Spiel mit beiden Listen der empfohlenen Spielerzahl', async () => {
		const client = await connect(fixture.a);
		const target = game(place(), 'Azul', {
			minPlayers: 2,
			maxPlayers: 5,
			bestPlayers: [3, 4],
			poorPlayers: [2],
			note: 'Meine Notiz',
			estimated: ['bestPlayers']
		});
		const read = await ok(client, 'spiel_lesen', { id: target.id });
		// Ein eigenes Bild kommt nur als Ja oder Nein vor, nie mit seiner Kennung.
		const { imageId, ...shown } = target;
		expect(read).toEqual({ ...shown, hasImage: false });
		expect(Object.keys(read).sort()).toEqual(
			['archivedAt', 'bestPlayers', 'color', 'complexity', 'estimated', 'hasImage', 'id', 'locationId', 'maxMinutes', 'maxPlayers', 'minMinutes', 'minPlayers', 'motif', 'note', 'playedBefore', 'poorPlayers', 'tags', 'title']
		);
		expect(read).toMatchObject({ bestPlayers: [3, 4], poorPlayers: [2], estimated: ['bestPlayers'], note: 'Meine Notiz' });
	});

	it('nennt bei jedem Werkzeug, das ein Spiel liefert, nur ob es ein Bild hat, nie die Kennung', async () => {
		const client = await connect(fixture.a);
		const where = place();
		const withImage = game(where, 'Mit Bild');
		const id = 'abcdef0123456789abcdef0123456789';
		fixture.db.prepare('UPDATE games SET image_id = ? WHERE id = ?').run(id, withImage.id);
		const plain = game(where, 'Ohne Bild');
		const results = [
			await ok(client, 'spiel_lesen', { id: withImage.id }),
			await ok(client, 'spiel_aendern', { id: withImage.id, note: 'x' }),
			await ok(client, 'spiel_archivieren', { id: withImage.id }),
			await ok(client, 'spiel_wiederherstellen', { id: withImage.id }),
			await ok(client, 'spiel_anlegen', { title: 'Neu', locationId: where })
		];
		for (const result of results) expect(Object.keys(result)).not.toContain('imageId');
		expect(results.map((result) => result.hasImage)).toEqual([true, true, true, true, false]);
		expect(JSON.stringify(results)).not.toContain(id);
		expect((await ok(client, 'spiel_lesen', { id: plain.id })).hasImage).toBe(false);
	});

	it('legt Spiele mit beiden Listen an, ändert sie und bestätigt sie mit estimated', async () => {
		const client = await connect(fixture.a);
		const where = place();
		const created = await ok(client, 'spiel_anlegen', {
			title: 'Azul',
			locationId: where,
			minPlayers: 2,
			maxPlayers: 4,
			bestPlayers: [4, 3, 4],
			poorPlayers: [2],
			estimated: ['bestPlayers', 'poorPlayers']
		});
		expect(created).toMatchObject({ bestPlayers: [3, 4], poorPlayers: [2], estimated: ['bestPlayers', 'poorPlayers'] });
		const changed = await ok(client, 'spiel_aendern', { id: created.id, poorPlayers: [] });
		expect(changed).toMatchObject({ bestPlayers: [3, 4], poorPlayers: [], estimated: ['bestPlayers'] });
		const confirmed = await ok(client, 'spiel_aendern', { id: created.id, estimated: [] });
		expect(confirmed).toMatchObject({ bestPlayers: [3, 4], estimated: [] });
	});

	it('meldet Listen, die nicht zusammenpassen, mit dem Feld', async () => {
		const client = await connect(fixture.a);
		const where = place();
		const both = await call(client, 'spiel_anlegen', { title: 'A', locationId: where, bestPlayers: [3], poorPlayers: [3] });
		expect(both).toMatchObject({ isError: true });
		expect(both.text).toContain('Die 3 steht');
		expect(both.text).toContain('(Angabe: poorPlayers)');
		const outside = await call(client, 'spiel_anlegen', { title: 'B', locationId: where, maxPlayers: 4, poorPlayers: [5] });
		expect(outside.text).toContain('höchstens 4');
		expect(outside.text).toContain('(Angabe: poorPlayers)');
		const target = game(where, 'C', { minPlayers: 2, maxPlayers: 6, bestPlayers: [5] });
		const narrowed = await call(client, 'spiel_aendern', { id: target.id, maxPlayers: 4 });
		expect(narrowed.text).toContain('(Angabe: maxPlayers)');
		expect(fixture.db.prepare('SELECT COUNT(*) AS n FROM games').get()).toEqual({ n: 1 });
	});

	it('legt Spiele an, ändert, zieht um, archiviert und stellt wieder her', async () => {
		const client = await connect(fixture.a);
		const first = place('Regal');
		const second = place('Keller');
		const created = await ok(client, 'spiel_anlegen', {
			title: ' Azul ',
			locationId: first,
			minPlayers: 2,
			maxPlayers: 4,
			complexity: 'mittel',
			tags: ['Legespiel'],
			estimated: ['complexity', 'tags']
		});
		expect(created).toMatchObject({ title: 'Azul', locationId: first, estimated: ['complexity', 'tags'] });

		// Umziehen und eine Schätzung bestätigen: ändert die Anfrage kein schätzbares Feld, ersetzt estimated die Liste.
		const moved = await ok(client, 'spiel_aendern', { id: created.id, locationId: second, estimated: ['tags'] });
		expect(moved).toMatchObject({ locationId: second, estimated: ['tags'] });
		// Ändert sie ein schätzbares Feld, gilt estimated nur für dieses; die Markierung an tags bleibt.
		const changed = await ok(client, 'spiel_aendern', { id: created.id, maxPlayers: 5, estimated: ['maxPlayers'] });
		expect(changed).toMatchObject({ maxPlayers: 5, estimated: ['maxPlayers', 'tags'] });

		// Archivieren behält den Standort; ohne Angabe kehrt das Spiel dorthin zurück.
		const archived = await ok(client, 'spiel_archivieren', { id: created.id });
		expect(archived).toMatchObject({ locationId: second });
		expect(archived.archivedAt).toEqual(expect.any(String));
		expect((await ok(client, 'spiele_suchen')).total).toBe(0);
		expect((await ok(client, 'spiele_suchen', { archived: true, locationId: second })).total).toBe(1);
		const back = await ok(client, 'spiel_wiederherstellen', { id: created.id });
		expect(back).toMatchObject({ locationId: second, archivedAt: null });

		// Mit Standort zieht es beim Wiederherstellen um.
		await ok(client, 'spiel_archivieren', { id: created.id });
		const restored = await ok(client, 'spiel_wiederherstellen', { id: created.id, locationId: first });
		expect(restored).toMatchObject({ locationId: first, archivedAt: null });

		// Erst das Löschen des Standorts leert ihn; dann ist beim Wiederherstellen einer Pflicht.
		await ok(client, 'spiel_archivieren', { id: created.id });
		deleteLocation(fixture.db, fixture.a, first);
		expect(await ok(client, 'spiel_lesen', { id: created.id })).toMatchObject({ locationId: null });
		const noPlace = await call(client, 'spiel_wiederherstellen', { id: created.id });
		expect(noPlace).toMatchObject({ isError: true });
		expect(noPlace.text).toContain('Wähle einen Standort');
		const again = await ok(client, 'spiel_wiederherstellen', { id: created.id, locationId: second });
		expect(again).toMatchObject({ locationId: second, archivedAt: null });
	});

	it('vorher_gespielt_setzen ändert mehrere Spiele oder keines', async () => {
		const client = await connect(fixture.a);
		const where = place();
		const one = game(where, 'Eins');
		const two = game(where, 'Zwei');
		expect(await ok(client, 'vorher_gespielt_setzen', { ids: [one.id, two.id], value: true })).toEqual({ updated: 2 });
		const broken = await call(client, 'vorher_gespielt_setzen', { ids: [one.id, 999999], value: null });
		expect(broken).toMatchObject({ isError: true });
		expect((await ok(client, 'spiel_lesen', { id: one.id })).playedBefore).toBe(true);
	});
});

describe('Sammelimport', () => {
	const rows = [
		{ title: 'Azul', location: 'Wohnzimmer', minPlayers: 2, bestPlayers: [3], poorPlayers: [2], estimated: ['minPlayers', 'bestPlayers'] },
		{ title: 'Catan', location: 'wohnzimmer' },
		{ title: '', location: 'Wohnzimmer' },
		{ title: 'Nirgends', location: 'Keller' }
	];

	it('läuft ohne Angabe als Probelauf und legt nichts an', async () => {
		const client = await connect(fixture.a);
		place('Wohnzimmer');
		const result = await ok(client, 'spiele_importieren', { rows });
		expect(result.dryRun).toBe(true);
		expect(result.rows.map((row: { status: string }) => row.status)).toEqual(['created', 'created', 'error', 'error']);
		expect(result.rows[0]).not.toHaveProperty('gameId');
		expect(fixture.db.prepare('SELECT COUNT(*) AS n FROM games').get()).toEqual({ n: 0 });
		expect((await ok(client, 'spiele_importieren', { rows, probelauf: true })).dryRun).toBe(true);
	});

	it('legt mit probelauf: false an und meldet Zeilenfehler, Dubletten und andere Standorte je Zeile', async () => {
		const client = await connect(fixture.a);
		place('Wohnzimmer');
		place('Keller');
		const result = await ok(client, 'spiele_importieren', { rows, probelauf: false });
		expect(result.dryRun).toBe(false);
		expect(result.rows.map((row: { status: string }) => row.status)).toEqual(['created', 'created', 'error', 'created']);
		const games = fixture.db.prepare('SELECT title, estimated, best_players, poor_players FROM games ORDER BY id').all();
		expect(games).toEqual([
			{ title: 'Azul', estimated: '["minPlayers","bestPlayers"]', best_players: '[3]', poor_players: '[2]' },
			{ title: 'Catan', estimated: '[]', best_players: '[]', poor_players: '[]' },
			{ title: 'Nirgends', estimated: '[]', best_players: '[]', poor_players: '[]' }
		]);
		const again = await ok(client, 'spiele_importieren', {
			probelauf: false,
			rows: [{ title: 'Azul', location: 'Wohnzimmer' }, { title: 'Azul', location: 'Keller' }]
		});
		expect(again.rows.map((row: { status: string }) => row.status)).toEqual(['duplicate', 'created_elsewhere']);
	});

	it('nimmt mehr als 200 Zeilen nicht an und prüft Zeilen einzeln statt den ganzen Aufruf abzulehnen', async () => {
		const client = await connect(fixture.a);
		place('Wohnzimmer');
		const tooMany = await call(client, 'spiele_importieren', {
			rows: Array.from({ length: 201 }, () => ({ title: 'A', location: 'Wohnzimmer' }))
		});
		expect(tooMany).toMatchObject({ isError: true });
		expect(tooMany.text).toContain('höchstens 200');
		const mixed = await ok(client, 'spiele_importieren', { rows: [{ title: 'Gut', location: 'Wohnzimmer' }, 'kaputt', { title: 'X', foo: 1 }] });
		expect(mixed.rows.map((row: { status: string }) => row.status)).toEqual(['created', 'error', 'error']);
	});
});

describe('Standorte, Mitspieler, Partien und Statistik', () => {
	it('legt Standorte und Mitspieler an und listet sie', async () => {
		const client = await connect(fixture.a);
		const regal = await ok(client, 'standort_anlegen', { name: ' Regal ' });
		expect(regal).toEqual({ id: expect.any(Number), name: 'Regal', isMain: true, gameCount: 0 });
		expect(await ok(client, 'standorte_auflisten')).toEqual({ locations: [regal] });
		const zoe = await ok(client, 'mitspieler_anlegen', { name: 'Zoe' });
		expect(zoe).toEqual({ id: expect.any(Number), name: 'Zoe' });
		expect(await ok(client, 'mitspieler_auflisten')).toEqual({ players: [zoe] });
		expect((await call(client, 'mitspieler_anlegen', { name: 'zoe' })).isError).toBe(true);
	});

	it('trägt Partien ein (wiederholbar), listet, ändert und löscht sie', async () => {
		const client = await connect(fixture.a);
		const where = place('Regal');
		const target = game(where, 'Azul');
		const created = await ok(client, 'partie_eintragen', {
			gameId: target.id,
			playedOn: '2026-03-01',
			newPlayers: ['Mia'],
			note: 'Knapp',
			requestId: 'anfrage-0001'
		});
		expect(created).toMatchObject({
			game: { id: target.id, title: 'Azul' },
			playedOn: '2026-03-01',
			locationId: where,
			locationName: 'Regal',
			players: [{ id: expect.any(Number), name: 'Mia' }],
			note: 'Knapp'
		});
		const again = await ok(client, 'partie_eintragen', { gameId: target.id, requestId: 'anfrage-0001' });
		expect(again.id).toBe(created.id);
		expect((await ok(client, 'partien_auflisten', { gameId: target.id })).plays).toHaveLength(1);
		await ok(client, 'partie_eintragen', { gameId: target.id, playedOn: '2026-02-01' });
		expect((await ok(client, 'partien_auflisten', { from: '2026-02-15' })).plays).toHaveLength(1);
		expect((await ok(client, 'partien_auflisten', { limit: 1 })).plays).toHaveLength(1);
		// total zählt alle Partien zu den Filtern, auch wenn limit die Liste kürzt.
		const cut = await ok(client, 'partien_auflisten', { limit: 1 });
		expect([cut.plays.length, cut.total]).toEqual([1, 2]);
		const filtered = await ok(client, 'partien_auflisten', { from: '2026-02-15', limit: 1 });
		expect([filtered.plays.length, filtered.total]).toEqual([1, 1]);
		expect((await ok(client, 'partien_auflisten')).total).toBe(2);

		// Ohne locationId bleibt der Ort der Partie, mit null verschwindet er samt Namen.
		const kept = await ok(client, 'partie_aendern', { id: created.id, note: null });
		expect(kept).toMatchObject({ note: null, locationId: where, locationName: 'Regal' });
		const cleared = await ok(client, 'partie_aendern', { id: created.id, locationId: null });
		expect(cleared).toMatchObject({ locationId: null, locationName: null });
		const players = await ok(client, 'partie_aendern', { id: created.id, playerIds: [] });
		expect(players.players).toEqual([]);

		expect(await ok(client, 'partie_loeschen', { id: created.id })).toEqual({ deleted: true, id: created.id });
		expect((await call(client, 'partie_loeschen', { id: created.id })).text).toBe('Diese Partie gibt es nicht.');
		expect((await ok(client, 'partien_auflisten')).plays).toHaveLength(1);
	});

	it('partien_auflisten kürzt wie angegeben und nennt in total die Zahl aller passenden Partien', async () => {
		const client = await connect(fixture.a);
		const target = game(place(), 'Azul');
		const now = new Date('2026-12-18T12:00:00Z');
		fixture.db.transaction(() => {
			for (let i = 0; i < 120; i++) createPlay(fixture.db, fixture.a, { gameId: target.id, playedOn: '2026-12-01' }, now);
		})();
		const standard = await ok(client, 'partien_auflisten');
		expect([standard.plays.length, standard.total]).toEqual([100, 120]);
		const few = await ok(client, 'partien_auflisten', { limit: 5 });
		expect([few.plays.length, few.total]).toEqual([5, 120]);
		const all = await ok(client, 'partien_auflisten', { limit: 500 });
		expect([all.plays.length, all.total]).toEqual([120, 120]);
		expect((await ok(client, 'partien_auflisten', { from: '2026-12-02' }))).toEqual({ plays: [], total: 0 });
	});

	it('statistik liefert alle vier Listen mit Gesamtzahlen und kurzen Spielen', async () => {
		const client = await connect(fixture.a);
		const where = place();
		const played = game(where, 'Gespielt', { note: 'nicht in der Statistik', color: 3 });
		const never = game(where, 'Nie', { playedBefore: false });
		const unknown = game(where, 'Unbekannt');
		await ok(client, 'partie_eintragen', { gameId: played.id, playedOn: '2026-01-01' });
		await ok(client, 'partie_eintragen', { gameId: played.id, playedOn: '2026-01-02' });

		const stats = await ok(client, 'statistik');
		expect(Object.keys(stats).sort()).toEqual(['longestAgo', 'mostPlayed', 'neverPlayed', 'noPlayYet', 'today', 'totals']);
		expect(stats.totals).toEqual({ mostPlayed: 1, longestAgo: 1, neverPlayed: 1, noPlayYet: 1 });
		const brief = (g: { id: number; title: string }) => ({ id: g.id, title: g.title, locationId: where });
		expect(stats.mostPlayed).toEqual([{ game: brief(played), count: 2, rank: 1 }]);
		expect(stats.longestAgo).toEqual([{ game: brief(played), lastPlayed: '2026-01-02', days: expect.any(Number), rank: 1 }]);
		expect(stats.neverPlayed).toEqual([brief(never)]);
		expect(stats.noPlayYet).toEqual([brief(unknown)]);
	});

	it('statistik begrenzt jede Liste (Standard 200) und nennt die Gesamtzahlen', async () => {
		const client = await connect(fixture.a);
		const where = place();
		fixture.db.transaction(() => {
			for (let i = 0; i < 230; i++) game(where, `Spiel ${String(i).padStart(3, '0')}`);
		})();
		const stats = await ok(client, 'statistik');
		expect(stats.totals.noPlayYet).toBe(230);
		expect(stats.noPlayYet).toHaveLength(200);
		const few = await ok(client, 'statistik', { limit: 2 });
		expect(few.noPlayYet).toHaveLength(2);
		expect(few.totals.noPlayYet).toBe(230);
	});
});

describe('verbindung_pruefen', () => {
	it('meldet, ob geschrieben werden darf', async () => {
		expect(await ok(await connect(fixture.a), 'verbindung_pruefen')).toEqual({ ok: true, schreiben: true });
		expect(await ok(await connect(fixture.a, true), 'verbindung_pruefen')).toEqual({
			ok: true,
			schreiben: false
		});
	});
});
