import { beforeEach, describe, expect, it, vi } from 'vitest';
import { archiveGame, createGame, getGame, searchGames } from '#lib/server/domain/games.js';
import { importGames, type ImportResult } from '#lib/server/domain/import.js';
import { createLocation, listLocations } from '#lib/server/domain/locations.js';
import { TITLE_MAX } from '#lib/games/types.js';
import { testDb } from '../support/db.js';
import { expectDomainError } from '../support/domain.js';

let fx: ReturnType<typeof testDb>;
let home: number;
let cellar: number;
beforeEach(() => {
	fx = testDb();
	home = createLocation(fx.db, fx.a, 'Zuhause');
	cellar = createLocation(fx.db, fx.a, 'Keller');
});

const gameCount = (account = fx.a) =>
	(fx.db.prepare('SELECT COUNT(*) AS n FROM games WHERE account_id = ?').get(account) as { n: number }).n;
const run = (rows: unknown[], dryRun = false, account = fx.a) =>
	importGames(fx.db, account, rows, dryRun);
const row = (title: string, location = 'Zuhause', extra: Record<string, unknown> = {}) => ({
	title,
	location,
	...extra
});
const statuses = (result: ImportResult) => result.rows.map((r) => r.status);
/** Ergebnis ohne die Nummern der neuen Spiele, damit Probelauf und echter Lauf vergleichbar sind. */
const withoutIds = (result: ImportResult) => result.rows.map(({ gameId: _gameId, ...rest }) => rest);
const failingInsert = (title: string) =>
	fx.db.exec(
		`CREATE TRIGGER fail_insert BEFORE INSERT ON games WHEN NEW.title = '${title}'
		 BEGIN SELECT RAISE(ABORT, 'Störung'); END`
	);

describe('Grenzen', () => {
	it('nimmt 200 Zeilen an', () => {
		const rows = Array.from({ length: 200 }, (_, i) => row(`Spiel ${i}`));
		const result = run(rows);
		expect(result.rows).toHaveLength(200);
		expect(result.rows.every((r) => r.status === 'created')).toBe(true);
		expect(gameCount()).toBe(200);
	});

	it('lehnt 201 Zeilen ab und legt nichts an', () => {
		const rows = Array.from({ length: 201 }, (_, i) => row(`Spiel ${i}`));
		expectDomainError(() => run(rows), 'invalid', 'rows');
		expectDomainError(() => run(rows, true), 'invalid', 'rows');
		expect(gameCount()).toBe(0);
	});

	it('lehnt Eingaben ab, die keine Liste sind oder kein Ja/Nein für den Probelauf haben', () => {
		expectDomainError(() => run({ title: 'Azul' } as unknown as unknown[]), 'invalid', 'rows');
		expectDomainError(() => run(null as unknown as unknown[]), 'invalid', 'rows');
		expectDomainError(() => run([], 'ja' as unknown as boolean), 'invalid', 'dryRun');
		expect(gameCount()).toBe(0);
	});

	it('liefert für eine leere Liste ein leeres Ergebnis', () => {
		expect(run([])).toEqual({ dryRun: false, rows: [] });
		expect(run([], true)).toEqual({ dryRun: true, rows: [] });
	});
});

describe('Anlegen', () => {
	it('legt Spiele am genannten Standort an und meldet Nummer und Titel', () => {
		const result = run([row('Azul'), row('Catan', 'Keller')]);
		expect(result.dryRun).toBe(false);
		const [azul, catan] = result.rows;
		expect(azul).toEqual({ index: 0, title: 'Azul', status: 'created', gameId: expect.any(Number) });
		expect(catan).toEqual({ index: 1, title: 'Catan', status: 'created', gameId: expect.any(Number) });
		expect(getGame(fx.db, fx.a, azul.gameId as number)).toMatchObject({ title: 'Azul', locationId: home });
		expect(getGame(fx.db, fx.a, catan.gameId as number)).toMatchObject({ title: 'Catan', locationId: cellar });
	});

	it('speichert alle Angaben der Zeile wie createGame', () => {
		const full = {
			minPlayers: 2,
			maxPlayers: 4,
			minMinutes: 30,
			maxMinutes: 45,
			complexity: 'mittel',
			tags: ['Legespiel', 'legespiel'],
			note: 'Mit Erweiterung',
			color: 8,
			motif: 'fliesen',
			playedBefore: false,
			bestPlayers: [4, 3, 4],
			poorPlayers: [2],
			estimated: ['maxPlayers', 'bestPlayers', 'poorPlayers', 'tags']
		};
		const [result] = run([row('  Azul ', ' zuhause ', full)]).rows;
		expect(result).toMatchObject({ title: 'Azul', status: 'created' });
		const expected = createGame(fx.db, fx.a, { title: 'Azul 2', locationId: home, ...full } as never);
		expect(getGame(fx.db, fx.a, result.gameId as number)).toEqual({
			...expected,
			id: result.gameId,
			title: 'Azul'
		});
		expect(expected).toMatchObject({
			bestPlayers: [3, 4],
			poorPlayers: [2],
			estimated: ['maxPlayers', 'bestPlayers', 'poorPlayers', 'tags']
		});
	});

	it('speichert das Motiv und meldet ein unbekanntes in der Zeile', () => {
		const result = run([row('Azul', 'Zuhause', { motif: 'kessel' }), row('Catan', 'Zuhause', { motif: 'drache' })]);
		expect(statuses(result)).toEqual(['created', 'error']);
		expect(getGame(fx.db, fx.a, result.rows[0].gameId as number).motif).toBe('kessel');
		expect(result.rows[1].message).toMatch(/Motiv[^]*berge[^]*zug/);
	});

	it('nimmt beide Listen der empfohlenen Spielerzahl an, auch im Probelauf', () => {
		const rows = [row('Azul', 'Zuhause', { minPlayers: 2, maxPlayers: 4, bestPlayers: [3], poorPlayers: [2] })];
		expect(statuses(run(rows, true))).toEqual(['created']);
		expect(gameCount()).toBe(0);
		const [result] = run(rows).rows;
		expect(getGame(fx.db, fx.a, result.gameId as number)).toMatchObject({ bestPlayers: [3], poorPlayers: [2] });
	});

	it('findet den Standort über textKey: Groß- und Kleinschreibung, Leerraum, Unicode', () => {
		const umlaut = createLocation(fx.db, fx.a, 'Küche');
		const result = run([row('A', 'KELLER'), row('B', '  keller  '), row('C', 'Ku\u0308che')]);
		expect(statuses(result)).toEqual(['created', 'created', 'created']);
		expect(getGame(fx.db, fx.a, result.rows[0].gameId as number).locationId).toBe(cellar);
		expect(getGame(fx.db, fx.a, result.rows[2].gameId as number).locationId).toBe(umlaut);
	});

	it('zählt index von null, in der Reihenfolge der Eingabe', () => {
		const result = run([row('C'), row('A'), row('B')]);
		expect(result.rows.map((r) => [r.index, r.title])).toEqual([
			[0, 'C'],
			[1, 'A'],
			[2, 'B']
		]);
	});
});

describe('Probelauf', () => {
	const mixed = () => [
		row('Azul'),
		row('Catan', 'Keller'),
		row('azul'),
		row('Azul', 'Keller'),
		row('Wizard', 'Garage'),
		null,
		row('Pandemie', 'Zuhause', { minPlayers: 0 }),
		row('Zug um Zug')
	];

	it('liefert dieselben Status und Meldungen wie der echte Lauf und ändert nichts', () => {
		createGame(fx.db, fx.a, { title: 'Catan', locationId: home });
		const before = gameCount();
		const dry = run(mixed(), true);
		expect(dry.dryRun).toBe(true);
		expect(gameCount()).toBe(before);
		expect(dry.rows.every((r) => !('gameId' in r))).toBe(true);

		const real = run(mixed(), false);
		expect(real.dryRun).toBe(false);
		expect(withoutIds(real)).toEqual(withoutIds(dry));
		expect(statuses(real)).toEqual([
			'created',
			'created_elsewhere',
			'duplicate',
			'created_elsewhere',
			'error',
			'error',
			'error',
			'created'
		]);
		expect(gameCount()).toBe(before + 4);
		for (const r of real.rows) {
			if (r.status === 'created' || r.status === 'created_elsewhere') {
				expect(typeof r.gameId).toBe('number');
			} else {
				expect(r).not.toHaveProperty('gameId');
			}
		}
	});

	it('lässt jede Tabelle der Datenbank unverändert', () => {
		const ids = createGame(fx.db, fx.a, { title: 'Catan', locationId: home }).id;
		archiveGame(fx.db, fx.a, ids);
		createGame(fx.db, fx.b, { title: 'Fremd', locationId: createLocation(fx.db, fx.b, 'Woanders') });
		const tables = fx.db
			.prepare("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name")
			.pluck()
			.all() as string[];
		expect(tables).toEqual(
			expect.arrayContaining(['accounts', 'api_keys', 'games', 'locations', 'play_players', 'players', 'plays', 'sessions'])
		);
		const everything = () =>
			Object.fromEntries(tables.map((table) => [table, fx.db.prepare(`SELECT * FROM "${table}" ORDER BY rowid`).all()]));
		const before = everything();

		const dry = run(mixed(), true);

		expect(dry.rows.filter((r) => r.status === 'created' || r.status === 'created_elsewhere')).not.toHaveLength(0);
		expect(everything()).toEqual(before);
		// Der echte Lauf danach beginnt bei derselben Nummer, als hätte es den Probelauf nie gegeben.
		const first = run([row('Neu')]).rows[0].gameId;
		expect(first).toBe(Number(fx.db.prepare('SELECT MAX(id) FROM games').pluck().get()));
		expect(fx.db.prepare('SELECT COUNT(*) FROM games WHERE id > ?').pluck().get(first)).toBe(0);
	});

	it('legt weder Spiele noch Standorte an', () => {
		run(mixed(), true);
		expect(listLocations(fx.db, fx.a).map((l) => l.name)).toEqual(['Zuhause', 'Keller']);
		expect(gameCount()).toBe(0);
	});

	it('erkennt Wiederholungen innerhalb der Anfrage wie der echte Lauf', () => {
		const result = run([row('Azul'), row('Azul')], true);
		expect(statuses(result)).toEqual(['created', 'duplicate']);
	});

	it('wirft auch im Probelauf einen unerwarteten Fehler und ändert nichts', () => {
		failingInsert('Boom');
		expect(() => run([row('Azul'), row('Boom')], true)).toThrow('Störung');
		expect(gameCount()).toBe(0);
	});
});

describe('Dubletten', () => {
	beforeEach(() => {
		createGame(fx.db, fx.a, { title: 'Flügelschlag', locationId: home });
	});

	it('überspringt gleiche Titel am selben Standort, ohne auf Schreibweise und Leerraum zu achten', () => {
		const result = run([row('FLÜGELSCHLAG'), row('Flügelschlag '), row('flu\u0308gelschlag')]);
		expect(statuses(result)).toEqual(['duplicate', 'duplicate', 'duplicate']);
		for (const r of result.rows) {
			expect(r.message).toMatch(/Zuhause/u);
			expect(r).not.toHaveProperty('gameId');
		}
		expect(gameCount()).toBe(1);
	});

	it('legt denselben Titel am anderen Standort an und nennt den anderen Standort', () => {
		const result = run([row('flügelschlag', 'Keller'), row('Flügelschlag ', 'Keller')]);
		expect(statuses(result)).toEqual(['created_elsewhere', 'duplicate']);
		expect(result.rows[0].message).toMatch(/Zuhause/u);
		expect(result.rows[0].gameId).toEqual(expect.any(Number));
		expect(result.rows[1].message).toMatch(/Keller/u);
		expect(gameCount()).toBe(2);
	});

	it('wertet denselben Titel zweimal in einer Anfrage: die zweite Zeile ist eine Dublette', () => {
		const result = run([row('Azul'), row('azul '), row('AZUL')]);
		expect(statuses(result)).toEqual(['created', 'duplicate', 'duplicate']);
		expect(result.rows[0]).not.toHaveProperty('message');
		expect(gameCount()).toBe(2);
	});

	it('legt in einer Anfrage denselben Titel an zwei Standorten an, die zweite Zeile als „elsewhere“', () => {
		const result = run([row('Azul', 'Zuhause'), row('Azul', 'Keller'), row('Azul', 'Zuhause')]);
		expect(statuses(result)).toEqual(['created', 'created_elsewhere', 'duplicate']);
		expect(result.rows[1].message).toMatch(/Zuhause/u);
	});

	it('nennt bei mehreren anderen Standorten alle', () => {
		const garage = createLocation(fx.db, fx.a, 'Garage');
		createGame(fx.db, fx.a, { title: 'Azul', locationId: cellar });
		createGame(fx.db, fx.a, { title: 'Azul', locationId: home });
		const [result] = run([row('Azul', 'Garage')]).rows;
		expect(result.status).toBe('created_elsewhere');
		expect(result.message).toMatch(/Keller/u);
		expect(result.message).toMatch(/Zuhause/u);
		expect(getGame(fx.db, fx.a, result.gameId as number).locationId).toBe(garage);
	});

	it('zählt archivierte Spiele mit, an jedem Standort, und sagt, dass das Spiel im Archiv ist', () => {
		const archived = createGame(fx.db, fx.a, { title: 'Azul', locationId: home });
		archiveGame(fx.db, fx.a, archived.id);
		const result = run([row('azul', 'Zuhause'), row('AZUL', 'Keller')]);
		expect(statuses(result)).toEqual(['duplicate', 'duplicate']);
		for (const r of result.rows) expect(r.message).toMatch(/Archiv/u);
		expect(searchGames(fx.db, fx.a, { text: 'azul' })).toEqual([]);
	});

	it('kennt keine Spiele und Standorte eines anderen Kontos', () => {
		const homeB = createLocation(fx.db, fx.b, 'Zuhause');
		createLocation(fx.db, fx.b, 'Garage');
		createGame(fx.db, fx.b, { title: 'Azul', locationId: homeB });
		const mine = run([row('Azul'), row('Flügelschlag'), row('Wizard', 'Garage')]);
		expect(statuses(mine)).toEqual(['created', 'duplicate', 'error']);
		const theirs = run([row('Flügelschlag')], false, fx.b);
		expect(statuses(theirs)).toEqual(['created']);
		expect(gameCount(fx.b)).toBe(2);
		expect(gameCount()).toBe(2);
	});
});

describe('Fehler in einzelnen Zeilen', () => {
	it('meldet einen unbekannten Standort und legt die gültigen Zeilen an', () => {
		const result = run([row('Azul'), row('Catan', 'Garage'), row('Wizard', 'Dachboden'), row('Pandemie')]);
		expect(statuses(result)).toEqual(['created', 'error', 'error', 'created']);
		expect(result.rows[1]).toEqual({
			index: 1,
			title: 'Catan',
			status: 'error',
			message: 'Standort ‚Garage‘ gibt es nicht. Lege ihn zuerst an.'
		});
		expect(result.rows[2].message).toBe('Standort ‚Dachboden‘ gibt es nicht. Lege ihn zuerst an.');
		expect(gameCount()).toBe(2);
		expect(listLocations(fx.db, fx.a)).toHaveLength(2);
	});

	it('nennt den fehlenden Standort wörtlich: „Standort ‚Keller‘ gibt es nicht. Lege ihn zuerst an.“', () => {
		fx = testDb();
		createLocation(fx.db, fx.a, 'Zuhause');
		const result = run([row('Azul', 'Keller'), row('Catan')]);
		expect(result.rows[0].message).toBe('Standort ‚Keller‘ gibt es nicht. Lege ihn zuerst an.');
		expect(statuses(result)).toEqual(['error', 'created']);
	});

	it('meldet Zeilen, die kein Objekt sind, mit leerem Titel, und macht weiter', () => {
		const result = run([null, 'Azul', 5, ['Azul'], undefined, row('Catan')]);
		expect(statuses(result)).toEqual(['error', 'error', 'error', 'error', 'error', 'created']);
		for (const r of result.rows.slice(0, 5)) {
			expect(r.title).toBe('');
			expect(r.message).toMatch(/\S/u);
			expect(r).not.toHaveProperty('gameId');
		}
		expect(result.rows.map((r) => r.index)).toEqual([0, 1, 2, 3, 4, 5]);
		expect(gameCount()).toBe(1);
	});

	it('meldet Zeilen mit falschen Angaben mit der Meldung des Schemas', () => {
		const result = run([
			{ location: 'Zuhause' },
			{ title: 'Azul' },
			{ title: '', location: 'Zuhause' },
			row('Azul', 'Zuhause', { minPlayers: 0 }),
			row('Azul', 'Zuhause', { locationId: home }),
			row('Azul', 'Zuhause', { imageId: 'x' }),
			{ title: 'Azul', location: 5 },
			row('Azul', '   '),
			row('Azul', 'Zuhause', { complexity: 'extrem' }),
			row('Azul', 'Zuhause', { note: 'x'.repeat(2001) }),
			row('Azul', 'Zuhause', { estimated: ['title'] }),
			row('Azul', 'Zuhause', { bestPlayers: [0] }),
			row('Azul', 'Zuhause', { poorPlayers: '4' }),
			row('Gut')
		]);
		expect(statuses(result)).toEqual([...Array(13).fill('error'), 'created']);
		expect(result.rows[0]).toMatchObject({ title: '', message: 'Gib einen Titel ein.' });
		expect(result.rows[1]).toMatchObject({ title: 'Azul', message: expect.stringMatching(/Standort/u) });
		expect(result.rows[3].message).toMatch(/1 bis 99/u);
		expect(result.rows[4].message).toMatch(/locationId/u);
		expect(result.rows[5].message).toMatch(/imageId/u);
		expect(result.rows[6].message).toMatch(/Standort/u);
		expect(result.rows[8].message).toMatch(/leicht, mittel oder schwer/u);
		expect(result.rows[9].message).toMatch(/2000/u);
		expect(result.rows[10].message).toMatch(/minPlayers/u);
		expect(result.rows[11].message).toMatch(/1 bis 99/u);
		expect(result.rows[12].message).toBe('Die Personenzahlen müssen eine Liste sein.');
		for (const r of result.rows.slice(0, 13)) expect(r.message).toMatch(/\S/u);
		expect(gameCount()).toBe(1);
	});

	it('kürzt den Titel einer fehlerhaften Zeile auf die Grenze des Titels, ohne ein Zeichen zu zerreißen', () => {
		// Das Emoji besteht aus zwei Einheiten; die Grenze fiele genau in seine Mitte.
		const long = `${'a'.repeat(TITLE_MAX - 1)}😀 und noch mehr`;
		const result = run([row(long), row(`  ${'b'.repeat(TITLE_MAX + 50)}  `), row('😀'.repeat(TITLE_MAX), 'Zuhause', { minPlayers: 0 })]);
		expect(statuses(result)).toEqual(['error', 'error', 'error']);
		expect(result.rows[0].title).toBe('a'.repeat(TITLE_MAX - 1));
		expect(result.rows[1].title).toBe('b'.repeat(TITLE_MAX));
		expect(result.rows[2].title.isWellFormed()).toBe(true);
		expect(result.rows[2].title).toBe('😀'.repeat(TITLE_MAX / 2));
		for (const r of result.rows) expect(r.title.length).toBeLessThanOrEqual(TITLE_MAX);
	});

	it('meldet widersprüchliche Bereiche als Zeilenfehler, ohne etwas Halbes zu hinterlassen', () => {
		const result = run([
			row('Azul', 'Zuhause', { minPlayers: 5, maxPlayers: 2 }),
			row('Catan', 'Zuhause', { minMinutes: 60, maxMinutes: 30 }),
			row('Wizard')
		]);
		expect(statuses(result)).toEqual(['error', 'error', 'created']);
		expect(result.rows[0].message).toMatch(/Spielerzahl/u);
		expect(result.rows[1].message).toMatch(/Dauer/u);
		expect(gameCount()).toBe(1);
	});

	it('meldet widersprüchliche Listen als Zeilenfehler: in beiden Listen und außerhalb der Grenzen', () => {
		const result = run([
			row('Azul', 'Zuhause', { bestPlayers: [3, 4], poorPlayers: [4] }),
			row('Catan', 'Zuhause', { minPlayers: 2, maxPlayers: 4, bestPlayers: [5] }),
			row('Wizard', 'Zuhause', { bestPlayers: [3], poorPlayers: [2] })
		]);
		expect(statuses(result)).toEqual(['error', 'error', 'created']);
		expect(result.rows[0].message).toMatch(/Die 4 steht/u);
		expect(result.rows[1].message).toMatch(/die 5/u);
		expect(gameCount()).toBe(1);
	});

	it('meldet eine fehlerhafte Zeile nicht als Dublette des Titels, der danach noch angelegt werden darf', () => {
		const result = run([row('Azul', 'Garage'), row('Azul')]);
		expect(statuses(result)).toEqual(['error', 'created']);
	});
});

describe('Alles oder nichts', () => {
	it('legt bei einem Datenbankfehler in der letzten Zeile kein Spiel an', () => {
		failingInsert('Letztes');
		createGame(fx.db, fx.a, { title: 'Bestand', locationId: home });
		const rows = [row('Azul'), row('Catan', 'Keller'), row('Letztes')];
		expect(() => run(rows)).toThrow('Störung');
		expect(gameCount()).toBe(1);
		expect(searchGames(fx.db, fx.a, { text: 'azul' })).toEqual([]);
	});

	it('wirft einen unerwarteten Fehler weiter, statt ihn als Zeilenfehler zu melden', () => {
		failingInsert('Boom');
		let caught: unknown;
		try {
			run([row('Boom')]);
		} catch (error) {
			caught = error;
		}
		expect(caught).toBeInstanceOf(Error);
		expect((caught as Error).name).not.toBe('DomainError');
		expect(gameCount()).toBe(0);
	});

	it('läuft in der Transaktion des Aufrufers und nimmt mit ihr alles zurück', () => {
		const outer = fx.db.transaction(() => {
			run([row('Azul')]);
			throw new Error('abgebrochen');
		});
		expect(() => outer()).toThrow('abgebrochen');
		expect(gameCount()).toBe(0);
	});

	it('lässt eine äußere Transaktion nach einem Probelauf weiterlaufen', () => {
		const outer = fx.db.transaction(() => {
			run([row('Azul')], true);
			run([row('Catan')]);
		});
		outer();
		expect(searchGames(fx.db, fx.a, {}).map((g) => g.title)).toEqual(['Catan']);
	});
});

describe('Abfragen', () => {
	it('fragt die vorhandenen Spiele einmal ab und nicht je Zeile', () => {
		const sql: string[] = [];
		const prepare = fx.db.prepare.bind(fx.db) as (source: string) => unknown;
		vi.spyOn(fx.db, 'prepare').mockImplementation(((source: string) => {
			sql.push(source);
			return prepare(source);
		}) as never);
		const rows = Array.from({ length: 50 }, (_, i) => row(`Spiel ${i % 25}`, i % 2 ? 'Keller' : 'Zuhause'));
		const result = run(rows);
		expect(result.rows.filter((r) => r.status === 'duplicate')).toHaveLength(0);
		const scans = sql.filter((s) => /^\s*SELECT/iu.test(s) && s.includes('title_key'));
		expect(scans).toHaveLength(1);
	});
});
