import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import BetterSqlite3 from 'better-sqlite3';
import { migrate, openDb, type Database, type Migration } from '#lib/server/db.js';
import { testDb } from '../support/db';

const userVersion = (db: Database) => db.pragma('user_version', { simple: true });
const tableNames = (db: Database) =>
	db
		.prepare("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%'")
		.pluck()
		.all() as string[];

describe('openDb', () => {
	let dir: string;
	beforeEach(() => {
		dir = mkdtempSync(join(tmpdir(), 'brettspiele-db-'));
	});
	afterEach(() => {
		rmSync(dir, { recursive: true, force: true });
	});

	it('migriert eine neue Datei, schaltet WAL und Fremdschlüssel ein', () => {
		const db = openDb(join(dir, 'app.db'));
		expect(userVersion(db)).toBeGreaterThanOrEqual(1);
		expect(db.pragma('journal_mode', { simple: true })).toBe('wal');
		expect(db.pragma('foreign_keys', { simple: true })).toBe(1);
		expect(tableNames(db).sort()).toEqual(
			[
				'accounts',
				'api_keys',
				'games',
				'locations',
				'play_players',
				'players',
				'plays',
				'sessions'
			].sort()
		);
		db.close();
	});

	it('ändert user_version beim zweiten Öffnen derselben Datei nicht', () => {
		const path = join(dir, 'app.db');
		const first = openDb(path);
		const version = userVersion(first);
		first.prepare("INSERT INTO accounts(issuer, sub) VALUES ('i', 's')").run();
		first.close();

		const second = openDb(path);
		expect(userVersion(second)).toBe(version);
		expect(second.prepare('SELECT count(*) FROM accounts').pluck().get()).toBe(1);
		second.close();
	});

	it('wendet nur neue Migrationen an, nach Nummer geordnet', () => {
		const path = join(dir, 'app.db');
		const m1: Migration = { version: 1, name: 'eins', sql: 'CREATE TABLE a (x INTEGER);' };
		const m2: Migration = { version: 2, name: 'zwei', sql: 'CREATE TABLE b (x INTEGER);' };
		const m3: Migration = { version: 10, name: 'zehn', sql: 'CREATE TABLE c (x INTEGER);' };
		openDb(path, [m1]).close();
		const db = openDb(path, [m3, m2, m1]);
		expect(userVersion(db)).toBe(10);
		expect(tableNames(db).sort()).toEqual(['a', 'b', 'c']);
		db.close();
	});

	it('hinterlässt bei fehlerhafter Migration weder Tabellen noch neue user_version', () => {
		const path = join(dir, 'app.db');
		const good: Migration = { version: 1, name: 'gut', sql: 'CREATE TABLE a (x INTEGER);' };
		const bad: Migration = {
			version: 2,
			name: 'kaputt',
			sql: 'CREATE TABLE b (x INTEGER); INSERT INTO gibt_es_nicht VALUES (1);'
		};
		openDb(path, [good]).close();

		expect(() => openDb(path, [good, bad])).toThrow(/kaputt/);

		const db = openDb(path, [good]);
		expect(userVersion(db)).toBe(1);
		expect(tableNames(db)).toEqual(['a']);
		db.close();
	});

	it('lässt bei fehlerhafter erster Migration eine leere Datenbank zurück', () => {
		const path = join(dir, 'app.db');
		const bad: Migration = {
			version: 1,
			name: 'kaputt',
			sql: 'CREATE TABLE a (x INTEGER); SELEKT 1;'
		};
		expect(() => openDb(path, [bad])).toThrow(/kaputt/);

		const db = openDb(path, []);
		expect(userVersion(db)).toBe(0);
		expect(tableNames(db)).toEqual([]);
		db.close();
	});

	it('liest den Stand noch einmal, wenn eine andere Instanz inzwischen migriert hat', () => {
		// Zwei Prozesse starten gemeinsam auf einer neuen Datei: Beide lesen Stand 0, einer migriert zuerst.
		const path = join(dir, 'app.db');
		const m1: Migration = { version: 1, name: 'eins', sql: 'CREATE TABLE a (x INTEGER);' };
		const m2: Migration = { version: 2, name: 'zwei', sql: 'CREATE TABLE b (x INTEGER);' };
		const slow = new BetterSqlite3(path);
		const fast = new BetterSqlite3(path);
		let overtaken = false;
		// Unmittelbar bevor `slow` die erste Migration beginnt, ist `fast` mit allen fertig.
		const lagging = new Proxy(slow, {
			get(target, property) {
				const value = Reflect.get(target, property, target);
				if (typeof value !== 'function') return value;
				if (property !== 'transaction') return value.bind(target);
				return (...args: unknown[]) => {
					if (!overtaken) {
						overtaken = true;
						migrate(fast, [m1, m2]);
					}
					return value.apply(target, args);
				};
			}
		});

		expect(() => migrate(lagging, [m1, m2])).not.toThrow();

		expect(overtaken).toBe(true);
		expect(userVersion(slow)).toBe(2);
		expect(tableNames(slow).sort()).toEqual(['a', 'b']);
		slow.close();
		fast.close();
	});

	it('lässt eine Datenbank, die schon auf dem neuesten Stand ist, in Ruhe: keine Schreibsperre, keine Transaktion', () => {
		// Der gewöhnliche Start: Nichts ist zu tun, also darf auch niemand warten, der gerade schreibt.
		const path = join(dir, 'app.db');
		const m1: Migration = { version: 1, name: 'eins', sql: 'CREATE TABLE a (x INTEGER);' };
		const m2: Migration = { version: 2, name: 'zwei', sql: 'CREATE TABLE b (x INTEGER);' };
		openDb(path, [m1, m2]).close();
		const writer = new BetterSqlite3(path);
		writer.exec('BEGIN IMMEDIATE');
		// Kurze Wartezeit: Eine Migration, die die Sperre bräuchte, scheiterte hier schnell statt nach 5 s.
		const reader = new BetterSqlite3(path, { timeout: 50 });
		let transactions = 0;
		const watched = new Proxy(reader, {
			get(target, property) {
				const value = Reflect.get(target, property, target);
				if (typeof value !== 'function') return value;
				if (property === 'transaction') transactions += 1;
				return value.bind(target);
			}
		});

		expect(() => migrate(watched, [m1, m2])).not.toThrow();
		expect(() => migrate(watched, [m2])).not.toThrow();
		expect(() => migrate(watched, [])).not.toThrow();

		expect(transactions).toBe(0);
		writer.exec('ROLLBACK');
		writer.close();
		reader.close();
	});

	it('wendet eine neue Migration trotzdem an, wenn sie fehlt', () => {
		const path = join(dir, 'app.db');
		const m1: Migration = { version: 1, name: 'eins', sql: 'CREATE TABLE a (x INTEGER);' };
		const m2: Migration = { version: 2, name: 'zwei', sql: 'CREATE TABLE b (x INTEGER);' };
		openDb(path, [m1]).close();
		const db = openDb(path, [m1, m2]);
		expect(userVersion(db)).toBe(2);
		expect(tableNames(db).sort()).toEqual(['a', 'b']);
		db.close();
	});

	it('öffnet keine Datenbank, die eine neuere Version der App schon weiter migriert hat, und lässt sie unverändert', () => {
		const path = join(dir, 'app.db');
		const m1: Migration = { version: 1, name: 'eins', sql: 'CREATE TABLE a (x INTEGER);' };
		const m2: Migration = { version: 2, name: 'zwei', sql: 'CREATE TABLE b (x INTEGER);' };
		openDb(path, [m1, m2]).close();

		expect(() => openDb(path, [m1])).toThrow(/neueren Version der App.*Datenbankstand 2.*kennt nur 1/);

		const db = openDb(path, [m1, m2]);
		expect(userVersion(db)).toBe(2);
		expect(tableNames(db).sort()).toEqual(['a', 'b']);
		db.close();
	});

	it('bemerkt auch eine neuere Version, die erst während der eigenen Migration weiter migriert', () => {
		const path = join(dir, 'app.db');
		const m1: Migration = { version: 1, name: 'eins', sql: 'CREATE TABLE a (x INTEGER);' };
		const m2: Migration = { version: 2, name: 'zwei', sql: 'CREATE TABLE b (x INTEGER);' };
		const older = new BetterSqlite3(path);
		const newer = new BetterSqlite3(path);
		const lagging = new Proxy(older, {
			get(target, property) {
				const value = Reflect.get(target, property, target);
				if (typeof value !== 'function') return value;
				if (property !== 'transaction') return value.bind(target);
				return (...args: unknown[]) => {
					migrate(newer, [m1, m2]);
					return value.apply(target, args);
				};
			}
		});

		expect(() => migrate(lagging, [m1])).toThrow(/^Die Datenbank stammt aus einer neueren Version der App/);

		older.close();
		newer.close();
	});

	it('lehnt doppelte Migrationsnummern ab', () => {
		const m: Migration = { version: 1, name: 'a', sql: 'SELECT 1;' };
		expect(() => openDb(':memory:', [m, { ...m, name: 'b' }])).toThrow(/doppelt/);
	});
});

describe('testDb', () => {
	it('liefert eine migrierte Datenbank im Speicher mit zwei verschiedenen Konten', () => {
		const { db, a, b } = testDb();
		expect(a).not.toBe(b);
		expect(db.prepare('SELECT id FROM accounts ORDER BY id').pluck().all()).toEqual([a, b]);
		expect(db.pragma('foreign_keys', { simple: true })).toBe(1);
		expect(userVersion(db)).toBeGreaterThanOrEqual(1);
	});

	it('liefert jedes Mal eine frische, unabhängige Datenbank', () => {
		const first = testDb();
		first.db.prepare('INSERT INTO locations(account_id, name, name_key) VALUES (?, ?, ?)').run(
			first.a,
			'Regal',
			'regal'
		);
		const second = testDb();
		expect(second.db.prepare('SELECT count(*) FROM locations').pluck().get()).toBe(0);
	});
});

describe('Schema', () => {
	const setup = () => {
		const { db, a, b } = testDb();
		const location = (account: number, name: string) =>
			Number(
				db
					.prepare('INSERT INTO locations(account_id, name, name_key) VALUES (?, ?, ?)')
					.run(account, name, name.toLowerCase()).lastInsertRowid
			);
		const game = (account: number, title: string, locationId: number | null, extra = '') =>
			Number(
				db
					.prepare(
						`INSERT INTO games(account_id, title, title_key, location_id${extra ? ', ' + extra.split('=')[0] : ''})
						 VALUES (?, ?, ?, ?${extra ? ', ' + extra.split('=')[1] : ''})`
					)
					.run(account, title, title.toLowerCase(), locationId).lastInsertRowid
			);
		const play = (account: number, gameId: number, locationId: number | null, name: string | null) =>
			Number(
				db
					.prepare(
						"INSERT INTO plays(account_id, game_id, played_on, location_id, location_name) VALUES (?, ?, '2026-12-18', ?, ?)"
					)
					.run(account, gameId, locationId, name).lastInsertRowid
			);
		return { db, a, b, location, game, play };
	};

	it('speichert Zeitpunkte als ISO-Text in UTC', () => {
		const { db, a } = setup();
		const created = db.prepare('SELECT created_at FROM accounts WHERE id = ?').pluck().get(a);
		expect(created).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
	});

	it('hält Standort- und Mitspielernamen je Konto eindeutig, über Konten hinweg nicht', () => {
		const { db, a, b, location } = setup();
		location(a, 'Zuhause');
		expect(() => location(a, 'Zuhause')).toThrow(/UNIQUE/);
		expect(() => location(b, 'Zuhause')).not.toThrow();
		const insertPlayer = db.prepare('INSERT INTO players(account_id, name, name_key) VALUES (?, ?, ?)');
		insertPlayer.run(a, 'Anna', 'anna');
		expect(() => insertPlayer.run(a, 'ANNA', 'anna')).toThrow(/UNIQUE/);
		expect(() => insertPlayer.run(b, 'Anna', 'anna')).not.toThrow();
	});

	it('erzwingt Fremdschlüssel', () => {
		const { game, a } = setup();
		expect(() => game(a, 'Catan', 999)).toThrow(/FOREIGN KEY/);
	});

	it('verlangt für ein Spiel einen Standort, außer es ist archiviert', () => {
		const { db, game, location, a } = setup();
		expect(() => game(a, 'Ohne Ort', null)).toThrow(/CHECK/);
		expect(() => game(a, 'Archiviert', null, "archived_at='2026-12-18T10:00:00.000Z'")).not.toThrow();
		const id = game(a, 'Catan', location(a, 'Zuhause'));
		expect(() =>
			db.prepare('UPDATE games SET location_id = NULL WHERE id = ?').run(id)
		).toThrow(/CHECK/);
	});

	it('prüft Komplexität, Farbe, JSON-Spalten und „schon gespielt“', () => {
		const { db, game, location, a } = setup();
		const loc = location(a, 'Zuhause');
		expect(() => game(a, 'X', loc, "complexity='extrem'")).toThrow(/CHECK/);
		expect(() => game(a, 'X', loc, 'color=0')).toThrow(/CHECK/);
		expect(() => game(a, 'X', loc, 'color=9')).toThrow(/CHECK/);
		expect(() => game(a, 'X', loc, 'played_before=2')).toThrow(/CHECK/);
		expect(() => game(a, 'X', loc, "tags='kein json'")).toThrow(/CHECK/);
		expect(() => game(a, 'X', loc, "motif='drache'")).toThrow(/CHECK/);
		const id = game(a, 'Gültig', loc, "complexity='mittel'");
		const row = db.prepare('SELECT tags, estimated, color, motif, played_before FROM games WHERE id = ?').get(id);
		expect(row).toEqual({ tags: '[]', estimated: '[]', color: null, motif: null, played_before: null });
	});

	it('verbietet das Löschen eines Standorts, an dem ein Spiel steht', () => {
		const { db, game, location, a } = setup();
		const loc = location(a, 'Zuhause');
		game(a, 'Catan', loc);
		expect(() => db.prepare('DELETE FROM locations WHERE id = ?').run(loc)).toThrow(/FOREIGN KEY/);
	});

	it('setzt beim Löschen eines Standorts Hauptstandort und Partien auf NULL, der Name bleibt', () => {
		const { db, game, location, play, a } = setup();
		const home = location(a, 'Zuhause');
		const game1 = game(a, 'Catan', location(a, 'Regal'));
		const play1 = play(a, game1, home, 'Zuhause');
		db.prepare('UPDATE accounts SET main_location_id = ? WHERE id = ?').run(home, a);

		db.prepare('DELETE FROM locations WHERE id = ?').run(home);

		expect(db.prepare('SELECT main_location_id FROM accounts WHERE id = ?').pluck().get(a)).toBeNull();
		expect(db.prepare('SELECT location_id, location_name FROM plays WHERE id = ?').get(play1)).toEqual({
			location_id: null,
			location_name: 'Zuhause'
		});
	});

	it('verbietet das Löschen von Spielen und Mitspielern mit Partien, löscht Teilnahmen mit der Partie', () => {
		const { db, game, location, play, a } = setup();
		const g = game(a, 'Catan', location(a, 'Zuhause'));
		const p = Number(
			db.prepare("INSERT INTO players(account_id, name, name_key) VALUES (?, 'Anna', 'anna')").run(a)
				.lastInsertRowid
		);
		const pl = play(a, g, null, null);
		db.prepare('INSERT INTO play_players(play_id, player_id) VALUES (?, ?)').run(pl, p);

		expect(() => db.prepare('DELETE FROM games WHERE id = ?').run(g)).toThrow(/FOREIGN KEY/);
		expect(() => db.prepare('DELETE FROM players WHERE id = ?').run(p)).toThrow(/FOREIGN KEY/);

		db.prepare('DELETE FROM plays WHERE id = ?').run(pl);
		expect(db.prepare('SELECT count(*) FROM play_players').pluck().get()).toBe(0);
		expect(() => db.prepare('DELETE FROM players WHERE id = ?').run(p)).not.toThrow();
		expect(() => db.prepare('DELETE FROM games WHERE id = ?').run(g)).not.toThrow();
	});

	it('hält die Anfrage-Kennung einer Partie je Konto eindeutig', () => {
		const { db, game, location, a, b } = setup();
		const ga = game(a, 'Catan', location(a, 'Zuhause'));
		const gb = game(b, 'Catan', location(b, 'Zuhause'));
		const insert = db.prepare(
			"INSERT INTO plays(account_id, game_id, played_on, request_id) VALUES (?, ?, '2026-12-18', ?)"
		);
		insert.run(a, ga, 'req-1');
		expect(() => insert.run(a, ga, 'req-1')).toThrow(/UNIQUE/);
		expect(() => insert.run(b, gb, 'req-1')).not.toThrow();
		expect(() => insert.run(a, ga, null)).not.toThrow();
		expect(() => insert.run(a, ga, null)).not.toThrow();
	});

	it('nimmt beim Löschen eines Kontos alle seine Daten mit', () => {
		const { db, game, location, play, a, b } = setup();
		const g = game(a, 'Catan', location(a, 'Zuhause'));
		play(a, g, null, null);
		db.prepare("INSERT INTO sessions(token_hash, account_id, expires_at) VALUES ('h', ?, 'x')").run(a);
		db.prepare("INSERT INTO api_keys(account_id, name, key_hash) VALUES (?, 'k', 'kh')").run(a);
		db.prepare("INSERT INTO players(account_id, name, name_key) VALUES (?, 'Anna', 'anna')").run(a);

		db.prepare('DELETE FROM accounts WHERE id = ?').run(a);

		for (const table of ['sessions', 'api_keys', 'players', 'locations', 'games', 'plays']) {
			expect(db.prepare(`SELECT count(*) FROM ${table}`).pluck().get(), table).toBe(0);
		}
		expect(db.prepare('SELECT id FROM accounts').pluck().all()).toEqual([b]);
	});
});
