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
		dir = mkdtempSync(join(tmpdir(), 'boardrobe-db-'));
	});
	afterEach(() => {
		rmSync(dir, { recursive: true, force: true });
	});

	it('migrates a new file and switches on WAL and foreign keys', () => {
		const db = openDb(join(dir, 'app.db'));
		expect(userVersion(db)).toBeGreaterThanOrEqual(1);
		expect(db.pragma('journal_mode', { simple: true })).toBe('wal');
		expect(db.pragma('foreign_keys', { simple: true })).toBe(1);
		expect(tableNames(db).sort()).toEqual(
			[
				'accounts',
				'api_keys',
				'categories',
				'expansions',
				'game_categories',
				'game_explainers',
				'game_further_locations',
				'game_tags',
				'games',
				'locations',
				'play_expansions',
				'play_guests',
				'play_players',
				'players',
				'plays',
				'sessions',
				'share_links',
				'tags'
			].sort()
		);
		db.close();
	});

	it('does not change user_version when the same file is opened a second time', () => {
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

	it('applies only new migrations, ordered by number', () => {
		const path = join(dir, 'app.db');
		const m1: Migration = { version: 1, name: 'one', sql: 'CREATE TABLE a (x INTEGER);' };
		const m2: Migration = { version: 2, name: 'two', sql: 'CREATE TABLE b (x INTEGER);' };
		const m3: Migration = { version: 10, name: 'ten', sql: 'CREATE TABLE c (x INTEGER);' };
		openDb(path, [m1]).close();
		const db = openDb(path, [m3, m2, m1]);
		expect(userVersion(db)).toBe(10);
		expect(tableNames(db).sort()).toEqual(['a', 'b', 'c']);
		db.close();
	});

	it('leaves neither tables nor a new user_version behind after a faulty migration', () => {
		const path = join(dir, 'app.db');
		const good: Migration = { version: 1, name: 'good', sql: 'CREATE TABLE a (x INTEGER);' };
		const bad: Migration = {
			version: 2,
			name: 'broken',
			sql: 'CREATE TABLE b (x INTEGER); INSERT INTO does_not_exist VALUES (1);'
		};
		openDb(path, [good]).close();

		expect(() => openDb(path, [good, bad])).toThrow(/broken/);

		const db = openDb(path, [good]);
		expect(userVersion(db)).toBe(1);
		expect(tableNames(db)).toEqual(['a']);
		db.close();
	});

	it('leaves an empty database behind if the first migration is faulty', () => {
		const path = join(dir, 'app.db');
		const bad: Migration = {
			version: 1,
			name: 'broken',
			sql: 'CREATE TABLE a (x INTEGER); SELEKT 1;'
		};
		expect(() => openDb(path, [bad])).toThrow(/broken/);

		const db = openDb(path, []);
		expect(userVersion(db)).toBe(0);
		expect(tableNames(db)).toEqual([]);
		db.close();
	});

	it('reads the version again if another instance has migrated in the meantime', () => {
		// Two processes start together on a new file: both read version 0, one migrates first.
		const path = join(dir, 'app.db');
		const m1: Migration = { version: 1, name: 'one', sql: 'CREATE TABLE a (x INTEGER);' };
		const m2: Migration = { version: 2, name: 'two', sql: 'CREATE TABLE b (x INTEGER);' };
		const slow = new BetterSqlite3(path);
		const fast = new BetterSqlite3(path);
		let overtaken = false;
		// Immediately before `slow` begins the first migration, `fast` is finished with all of them.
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

	it('leaves a database that is already at the newest version alone: no write lock, no transaction', () => {
		// The ordinary start: there is nothing to do, so nobody may wait for whoever is writing just now.
		const path = join(dir, 'app.db');
		const m1: Migration = { version: 1, name: 'one', sql: 'CREATE TABLE a (x INTEGER);' };
		const m2: Migration = { version: 2, name: 'two', sql: 'CREATE TABLE b (x INTEGER);' };
		openDb(path, [m1, m2]).close();
		const writer = new BetterSqlite3(path);
		writer.exec('BEGIN IMMEDIATE');
		// Short waiting time: a migration that needed the lock would fail here quickly instead of after 5 s.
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

	it('still applies a new migration if it is missing', () => {
		const path = join(dir, 'app.db');
		const m1: Migration = { version: 1, name: 'one', sql: 'CREATE TABLE a (x INTEGER);' };
		const m2: Migration = { version: 2, name: 'two', sql: 'CREATE TABLE b (x INTEGER);' };
		openDb(path, [m1]).close();
		const db = openDb(path, [m1, m2]);
		expect(userVersion(db)).toBe(2);
		expect(tableNames(db).sort()).toEqual(['a', 'b']);
		db.close();
	});

	it('does not open a database that a newer version of the app has already migrated further, and leaves it unchanged', () => {
		const path = join(dir, 'app.db');
		const m1: Migration = { version: 1, name: 'one', sql: 'CREATE TABLE a (x INTEGER);' };
		const m2: Migration = { version: 2, name: 'two', sql: 'CREATE TABLE b (x INTEGER);' };
		openDb(path, [m1, m2]).close();

		expect(() => openDb(path, [m1])).toThrow(/newer version of the app.*database version 2.*knows only 1/);

		const db = openDb(path, [m1, m2]);
		expect(userVersion(db)).toBe(2);
		expect(tableNames(db).sort()).toEqual(['a', 'b']);
		db.close();
	});

	it('also notices a newer version that migrates further only during one’s own migration', () => {
		const path = join(dir, 'app.db');
		const m1: Migration = { version: 1, name: 'one', sql: 'CREATE TABLE a (x INTEGER);' };
		const m2: Migration = { version: 2, name: 'two', sql: 'CREATE TABLE b (x INTEGER);' };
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

		expect(() => migrate(lagging, [m1])).toThrow(/^The database comes from a newer version of the app/);

		older.close();
		newer.close();
	});

	it('rejects duplicate migration numbers', () => {
		const m: Migration = { version: 1, name: 'a', sql: 'SELECT 1;' };
		expect(() => openDb(':memory:', [m, { ...m, name: 'b' }])).toThrow(/used twice/);
	});
});

describe('testDb', () => {
	it('returns a migrated in-memory database with two different accounts', () => {
		const { db, a, b } = testDb();
		expect(a.accountId).not.toBe(b.accountId);
		expect(db.prepare('SELECT id FROM accounts ORDER BY id').pluck().all()).toEqual([a.accountId, b.accountId]);
		expect(db.pragma('foreign_keys', { simple: true })).toBe(1);
		expect(userVersion(db)).toBeGreaterThanOrEqual(1);
	});

	it('returns a fresh, independent database every time', () => {
		const first = testDb();
		first.db.prepare('INSERT INTO locations(account_id, name, name_key) VALUES (?, ?, ?)').run(
			first.a.accountId,
			'Shelf',
			'shelf'
		);
		const second = testDb();
		expect(second.db.prepare('SELECT count(*) FROM locations').pluck().get()).toBe(0);
	});
});

describe('Schema', () => {
	const setup = () => {
		// The rows are written straight to the tables, which hold ids.
		const { db, a: { accountId: a }, b: { accountId: b } } = testDb();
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

	it('stores points in time as ISO text in UTC', () => {
		const { db, a } = setup();
		const created = db.prepare('SELECT created_at FROM accounts WHERE id = ?').pluck().get(a);
		expect(created).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
	});

	it('keeps location and player names unique per account, but not across accounts', () => {
		const { db, a, b, location } = setup();
		location(a, 'Home');
		expect(() => location(a, 'Home')).toThrow(/UNIQUE/);
		expect(() => location(b, 'Home')).not.toThrow();
		const insertPlayer = db.prepare('INSERT INTO players(account_id, name, name_key) VALUES (?, ?, ?)');
		insertPlayer.run(a, 'Anna', 'anna');
		expect(() => insertPlayer.run(a, 'ANNA', 'anna')).toThrow(/UNIQUE/);
		expect(() => insertPlayer.run(b, 'Anna', 'anna')).not.toThrow();
	});

	it('enforces foreign keys', () => {
		const { game, a } = setup();
		expect(() => game(a, 'Catan', 999)).toThrow(/FOREIGN KEY/);
	});

	it('demands a location for a game unless it is archived', () => {
		const { db, game, location, a } = setup();
		expect(() => game(a, 'No place', null)).toThrow(/CHECK/);
		expect(() => game(a, 'Archived', null, "archived_at='2026-12-18T10:00:00.000Z'")).not.toThrow();
		const id = game(a, 'Catan', location(a, 'Home'));
		expect(() =>
			db.prepare('UPDATE games SET location_id = NULL WHERE id = ?').run(id)
		).toThrow(/CHECK/);
	});

	it('checks complexity, colour, JSON columns and “played before”', () => {
		const { db, game, location, a } = setup();
		const loc = location(a, 'Home');
		expect(() => game(a, 'X', loc, "complexity='extreme'")).toThrow(/CHECK/);
		expect(() => game(a, 'X', loc, 'color=0')).toThrow(/CHECK/);
		expect(() => game(a, 'X', loc, 'color=9')).toThrow(/CHECK/);
		expect(() => game(a, 'X', loc, 'played_before=2')).toThrow(/CHECK/);
		expect(() => game(a, 'X', loc, "estimated='not json'")).toThrow(/CHECK/);
		expect(() => game(a, 'X', loc, "motif='dragon'")).toThrow(/CHECK/);
		const id = game(a, 'Valid', loc, "complexity='medium'");
		const row = db.prepare('SELECT feel, estimated, color, motif, played_before FROM games WHERE id = ?').get(id);
		expect(row).toEqual({ feel: '[]', estimated: '[]', color: null, motif: null, played_before: null });
	});

	it('forbids deleting a location that has a game', () => {
		const { db, game, location, a } = setup();
		const loc = location(a, 'Home');
		game(a, 'Catan', loc);
		expect(() => db.prepare('DELETE FROM locations WHERE id = ?').run(loc)).toThrow(/FOREIGN KEY/);
	});

	it('sets main location and plays to NULL when a location is deleted, the name stays', () => {
		const { db, game, location, play, a } = setup();
		const home = location(a, 'Home');
		const game1 = game(a, 'Catan', location(a, 'Shelf'));
		const play1 = play(a, game1, home, 'Home');
		db.prepare('UPDATE accounts SET main_location_id = ? WHERE id = ?').run(home, a);

		db.prepare('DELETE FROM locations WHERE id = ?').run(home);

		expect(db.prepare('SELECT main_location_id FROM accounts WHERE id = ?').pluck().get(a)).toBeNull();
		expect(db.prepare('SELECT location_id, location_name FROM plays WHERE id = ?').get(play1)).toEqual({
			location_id: null,
			location_name: 'Home'
		});
	});

	it('forbids deleting games and players with plays, deletes participations together with the play', () => {
		const { db, game, location, play, a } = setup();
		const g = game(a, 'Catan', location(a, 'Home'));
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

	it('keeps the request id of a play unique per account', () => {
		const { db, game, location, a, b } = setup();
		const ga = game(a, 'Catan', location(a, 'Home'));
		const gb = game(b, 'Catan', location(b, 'Home'));
		const insert = db.prepare(
			"INSERT INTO plays(account_id, game_id, played_on, request_id) VALUES (?, ?, '2026-12-18', ?)"
		);
		insert.run(a, ga, 'req-1');
		expect(() => insert.run(a, ga, 'req-1')).toThrow(/UNIQUE/);
		expect(() => insert.run(b, gb, 'req-1')).not.toThrow();
		expect(() => insert.run(a, ga, null)).not.toThrow();
		expect(() => insert.run(a, ga, null)).not.toThrow();
	});

	it('takes all of an account’s data along when the account is deleted', () => {
		const { db, game, location, play, a, b } = setup();
		const g = game(a, 'Catan', location(a, 'Home'));
		play(a, g, null, null);
		db.prepare("INSERT INTO sessions(token_hash, account_id, expires_at) VALUES ('h', ?, 'x')").run(a);
		db.prepare("INSERT INTO api_keys(account_id, name, key_hash) VALUES (?, 'k', 'kh')").run(a);
		db.prepare("INSERT INTO share_links(account_id, token_hash, created_at) VALUES (?, 'th', 'x')").run(a);
		db.prepare("INSERT INTO players(account_id, name, name_key) VALUES (?, 'Anna', 'anna')").run(a);

		db.prepare('DELETE FROM accounts WHERE id = ?').run(a);

		for (const table of ['sessions', 'api_keys', 'share_links', 'players', 'locations', 'games', 'plays']) {
			expect(db.prepare(`SELECT count(*) FROM ${table}`).pluck().get(), table).toBe(0);
		}
		expect(db.prepare('SELECT id FROM accounts').pluck().all()).toEqual([b]);
	});
});
