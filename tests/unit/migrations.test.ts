import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { migrations, openDb, type Database } from '#lib/server/db.js';
import { getGame } from '#lib/server/domain/games.js';

const names = (db: Database, sql: string, ...params: unknown[]) =>
	db.prepare(sql).pluck().all(...params) as string[];
const tables = (db: Database) =>
	names(db, "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name");
const indexes = (db: Database) =>
	names(db, "SELECT name FROM sqlite_master WHERE type = 'index' AND name NOT LIKE 'sqlite_%' ORDER BY name");
const columns = (db: Database, table: string) => names(db, 'SELECT name FROM pragma_table_info(?)', table);
const foreignKeys = (db: Database, table: string) =>
	db.prepare('SELECT "table", "from", "to", on_update, on_delete FROM pragma_foreign_key_list(?) ORDER BY id').all(table);
const rows = (db: Database, sql: string) => db.prepare(sql).all();

// Die Spalten von `games`, die Migration 2 unberührt lässt.
const KEPT_GAME_COLUMNS = [
	'id',
	'account_id',
	'title',
	'title_key',
	'location_id',
	'min_players',
	'max_players',
	'min_minutes',
	'max_minutes',
	'complexity',
	'tags',
	'estimated',
	'note',
	'color',
	'played_before',
	'image_id',
	'archived_at',
	'created_at'
];
const KEPT_GAMES = `SELECT ${KEPT_GAME_COLUMNS.join(', ')} FROM games ORDER BY id`;

describe('Migration 2: empfohlene Spielerzahl', () => {
	let dir: string;
	beforeEach(() => {
		dir = mkdtempSync(join(tmpdir(), 'brettspiele-migration-'));
	});
	afterEach(() => {
		rmSync(dir, { recursive: true, force: true });
	});

	const stand1 = migrations.filter((migration) => migration.version === 1);
	// Der Stand, den dieser Test prüft; spätere Migrationen kommen hier nicht hinein.
	const stand2 = migrations.filter((migration) => migration.version <= 2);

	/** Eine Datenbank im Stand 1 mit Konten, Spielen (auch archivierten), Partien und Mitspielern. */
	function oldDatabase(path: string) {
		const db = openDb(path, stand1);
		// Die Spalte, die Migration 2 entfernt, trägt in diesem Stand Werte.
		const old = columns(db, 'games').filter((column) => !KEPT_GAME_COLUMNS.includes(column));
		expect(old).toHaveLength(1);

		const run = (sql: string, ...params: unknown[]) => Number(db.prepare(sql).run(...params).lastInsertRowid);
		const a = run("INSERT INTO accounts(issuer, sub) VALUES ('https://id.test', 'a')");
		const b = run("INSERT INTO accounts(issuer, sub) VALUES ('https://id.test', 'b')");
		const home = run("INSERT INTO locations(account_id, name, name_key) VALUES (?, 'Zuhause', 'zuhause')", a);
		const cellar = run("INSERT INTO locations(account_id, name, name_key) VALUES (?, 'Keller', 'keller')", a);
		const otherHome = run("INSERT INTO locations(account_id, name, name_key) VALUES (?, 'Zuhause', 'zuhause')", b);
		db.prepare('UPDATE accounts SET main_location_id = ? WHERE id = ?').run(home, a);
		const anna = run("INSERT INTO players(account_id, name, name_key) VALUES (?, 'Anna', 'anna')", a);
		run("INSERT INTO sessions(token_hash, account_id, expires_at) VALUES ('h', ?, '2027-01-01')", a);
		run("INSERT INTO api_keys(account_id, name, key_hash) VALUES (?, 'Schlüssel', 'kh')", a);

		const game = (account: number, title: string, location: number | null, archivedAt: string | null = null) =>
			run(
				`INSERT INTO games(account_id, title, title_key, location_id, archived_at, ${old[0]}) VALUES (?, ?, ?, ?, ?, 4711)`,
				account,
				title,
				title.toLowerCase(),
				location,
				archivedAt
			);
		const azul = game(a, 'Azul', home);
		db.prepare(
			`UPDATE games SET min_players = 2, max_players = 4, min_minutes = 30, max_minutes = 45, complexity = 'mittel',
			   tags = '["Legespiel"]', estimated = '["minPlayers","tags"]', note = 'Geschenk', color = 2, played_before = 1,
			   image_id = 'bild-1' WHERE id = ?`
		).run(azul);
		const catan = game(a, 'Catan', cellar);
		const archived = game(a, 'Archiviert', cellar, '2026-12-01T10:00:00.000Z');
		const orphan = game(a, 'Ohne Ort', null, '2026-12-02T10:00:00.000Z');
		game(b, 'Azul', otherHome);

		const play = (gameId: number, account: number, locationId: number | null) =>
			run(
				"INSERT INTO plays(account_id, game_id, played_on, location_id, location_name, note) VALUES (?, ?, '2026-12-05', ?, 'Zuhause', 'Notiz')",
				account,
				gameId,
				locationId
			);
		const azulPlay = play(azul, a, home);
		play(archived, a, cellar);
		play(orphan, a, null);
		db.prepare('INSERT INTO play_players(play_id, player_id) VALUES (?, ?)').run(azulPlay, anna);

		return { db, ids: { a, b, home, cellar, azul, catan, archived, orphan, azulPlay, anna }, old: old[0] };
	}

	const everything = (db: Database) => ({
		accounts: rows(db, 'SELECT * FROM accounts ORDER BY id'),
		locations: rows(db, 'SELECT * FROM locations ORDER BY id'),
		players: rows(db, 'SELECT * FROM players ORDER BY id'),
		sessions: rows(db, 'SELECT * FROM sessions ORDER BY token_hash'),
		apiKeys: rows(db, 'SELECT * FROM api_keys ORDER BY id'),
		games: rows(db, KEPT_GAMES),
		plays: rows(db, 'SELECT * FROM plays ORDER BY id'),
		playPlayers: rows(db, 'SELECT * FROM play_players ORDER BY play_id, player_id')
	});

	it('behält alle Daten, Fremdschlüssel und Indizes einer Datenbank im Stand 1', () => {
		const path = join(dir, 'app.db');
		const before = oldDatabase(path);
		const snapshot = everything(before.db);
		const keys = {
			games: foreignKeys(before.db, 'games'),
			plays: foreignKeys(before.db, 'plays'),
			playPlayers: foreignKeys(before.db, 'play_players'),
			accounts: foreignKeys(before.db, 'accounts')
		};
		const indexesBefore = indexes(before.db);
		const tablesBefore = tables(before.db);
		expect(before.db.pragma('user_version', { simple: true })).toBe(1);
		before.db.close();

		const db = openDb(path, stand2);

		expect(db.pragma('user_version', { simple: true })).toBe(2);
		expect(everything(db)).toEqual(snapshot);
		expect(db.pragma('foreign_key_check')).toEqual([]);
		expect(db.pragma('integrity_check', { simple: true })).toBe('ok');
		expect(db.pragma('foreign_keys', { simple: true })).toBe(1);
		expect(foreignKeys(db, 'games')).toEqual(keys.games);
		expect(foreignKeys(db, 'plays')).toEqual(keys.plays);
		expect(foreignKeys(db, 'play_players')).toEqual(keys.playPlayers);
		expect(foreignKeys(db, 'accounts')).toEqual(keys.accounts);
		expect(indexes(db)).toEqual(indexesBefore);
		// Genau eine Tabelle und eine Spalte von `games` entfallen, zwei Spalten kommen hinzu.
		expect(tables(db)).toEqual(
			['accounts', 'api_keys', 'games', 'locations', 'play_players', 'players', 'plays', 'sessions']
		);
		expect(tablesBefore).toHaveLength(tables(db).length + 1);
		expect(columns(db, 'games')).not.toContain(before.old);
		expect([...columns(db, 'games')].sort()).toEqual([...KEPT_GAME_COLUMNS, 'best_players', 'poor_players'].sort());
		db.close();
	});

	it('lässt die neuen Listen leer und die Spiele, auch archivierte, wie sie waren', () => {
		const path = join(dir, 'app.db');
		const { db: old, ids } = oldDatabase(path);
		old.close();
		const db = openDb(path, stand2);

		expect(rows(db, 'SELECT best_players, poor_players FROM games')).toEqual(
			Array.from({ length: 5 }, () => ({ best_players: '[]', poor_players: '[]' }))
		);
		expect(getGame(db, ids.a, ids.azul)).toMatchObject({
			title: 'Azul',
			minPlayers: 2,
			maxPlayers: 4,
			tags: ['Legespiel'],
			estimated: ['minPlayers', 'tags'],
			imageId: 'bild-1',
			bestPlayers: [],
			poorPlayers: []
		});
		expect(getGame(db, ids.a, ids.archived)).toMatchObject({ locationId: ids.cellar, archivedAt: '2026-12-01T10:00:00.000Z' });
		expect(getGame(db, ids.a, ids.orphan)).toMatchObject({ locationId: null, bestPlayers: [] });
		db.close();
	});

	it('erzwingt danach weiter Fremdschlüssel, Prüfungen und Kaskaden', () => {
		const path = join(dir, 'app.db');
		const { db: old, ids } = oldDatabase(path);
		old.close();
		const db = openDb(path, stand2);

		// Spiele mit Partien und Standorte mit Spielen lassen sich nicht löschen.
		expect(() => db.prepare('DELETE FROM games WHERE id = ?').run(ids.azul)).toThrow(/FOREIGN KEY/);
		expect(() => db.prepare('DELETE FROM games WHERE id = ?').run(ids.archived)).toThrow(/FOREIGN KEY/);
		expect(() => db.prepare('DELETE FROM locations WHERE id = ?').run(ids.cellar)).toThrow(/FOREIGN KEY/);
		expect(() => db.prepare('DELETE FROM players WHERE id = ?').run(ids.anna)).toThrow(/FOREIGN KEY/);
		// Ein Spiel im Regal braucht einen Standort; das Archiv nicht.
		expect(() =>
			db.prepare("INSERT INTO games(account_id, title, title_key) VALUES (?, 'X', 'x')").run(ids.a)
		).toThrow(/CHECK/);
		// Die neuen Spalten verlangen gültiges JSON.
		expect(() =>
			db.prepare("UPDATE games SET best_players = 'kein json' WHERE id = ?").run(ids.catan)
		).toThrow(/CHECK/);
		db.prepare("UPDATE games SET best_players = '[3,4]', poor_players = '[2]' WHERE id = ?").run(ids.catan);
		expect(getGame(db, ids.a, ids.catan)).toMatchObject({ bestPlayers: [3, 4], poorPlayers: [2] });

		// Kaskaden gelten weiter: Teilnahmen verschwinden mit der Partie, Konten mit allem Eigenen.
		db.prepare('DELETE FROM plays WHERE id = ?').run(ids.azulPlay);
		expect(db.prepare('SELECT count(*) FROM play_players').pluck().get()).toBe(0);
		db.prepare('UPDATE accounts SET main_location_id = NULL WHERE id = ?').run(ids.a);
		db.prepare('DELETE FROM plays WHERE account_id = ?').run(ids.a);
		db.prepare('DELETE FROM accounts WHERE id = ?').run(ids.a);
		expect(db.prepare('SELECT count(*) FROM games WHERE account_id = ?').pluck().get(ids.a)).toBe(0);
		expect(db.prepare('SELECT count(*) FROM games').pluck().get()).toBe(1);
		expect(db.pragma('foreign_key_check')).toEqual([]);
		db.close();
	});

	it('läuft auch auf einer leeren Datenbank im Stand 1 und beim zweiten Öffnen unverändert', () => {
		const path = join(dir, 'app.db');
		openDb(path, stand1).close();
		const first = openDb(path, stand2);
		expect(first.pragma('user_version', { simple: true })).toBe(2);
		expect(columns(first, 'games')).toEqual(expect.arrayContaining(['best_players', 'poor_players']));
		first.close();
		const second = openDb(path, stand2);
		expect(second.pragma('user_version', { simple: true })).toBe(2);
		second.close();
	});
});
