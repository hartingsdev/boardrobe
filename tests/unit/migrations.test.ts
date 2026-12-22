import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { migrate, migrations, openDb, type Database } from '#lib/server/db.js';
import { allPlayers } from '#lib/server/domain/players.js';
import { newestPlays } from '#lib/server/domain/plays.js';
import { callerForKey } from '#lib/server/auth/keys.js';
import { getGame } from '#lib/server/domain/games.js';
import { listPlays } from '#lib/server/domain/plays.js';
import { START_CATEGORIES } from '#lib/server/domain/start-categories.js';
import { chosenLanguage, hasNews } from '#lib/server/domain/account.js';
import { accountOf, ownerOf } from '#lib/server/scope.js';
import { COMPLEXITIES, MODES, MOTIFS, OUTCOMES } from '#lib/shared/types.js';

const names = (db: Database, sql: string, ...params: unknown[]) =>
	db.prepare(sql).pluck().all(...params) as string[];
const tables = (db: Database) =>
	names(db, "SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name");
const indexes = (db: Database) =>
	names(db, "SELECT name FROM sqlite_master WHERE type = 'index' AND name NOT LIKE 'sqlite_%' ORDER BY name");
const columns = (db: Database, table: string) => names(db, 'SELECT name FROM pragma_table_info(?)', table);
const foreignKeys = (db: Database, table: string) =>
	db.prepare('SELECT "table", "from", "to", on_update, on_delete FROM pragma_foreign_key_list(?) ORDER BY id').all(table);
/** Brings the database to the newest version, the only one the domain logic knows. */
const newest = (db: Database) => {
	migrate(db, migrations);
	return db;
};
const rows = (db: Database, sql: string) => db.prepare(sql).all();
/** The raw row of a game: the domain logic knows only the newest version, these tests check older ones. */
const gameRow = (db: Database, id: number) => db.prepare('SELECT * FROM games WHERE id = ?').get(id);

// The German values up to version 3 and the English ones that migration 4 turns them into.
const COMPLEXITY_VALUES = { leicht: 'light', mittel: 'medium', schwer: 'heavy' };
const MOTIF_VALUES = {
	berge: 'mountains',
	vogel: 'bird',
	planet: 'planet',
	mars: 'mars',
	fliesen: 'tiles',
	fabrik: 'factory',
	burg: 'castle',
	insel: 'island',
	agenten: 'agents',
	pyramide: 'pyramid',
	krone: 'crown',
	baum: 'tree',
	wuerfel: 'dice',
	stift: 'pencil',
	figuren: 'meeples',
	globus: 'globe',
	kessel: 'cauldron',
	feld: 'field',
	mond: 'moon',
	edelstein: 'gem',
	zug: 'train'
};

// The columns of `games` that migration 2 leaves untouched.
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

describe('Migration 2: recommended player counts', () => {
	let dir: string;
	beforeEach(() => {
		dir = mkdtempSync(join(tmpdir(), 'boardrobe-migration-'));
	});
	afterEach(() => {
		rmSync(dir, { recursive: true, force: true });
	});

	const version1 = migrations.filter((migration) => migration.version === 1);
	// The version this test checks; later migrations do not come into it.
	const version2 = migrations.filter((migration) => migration.version <= 2);

	/** A database at version 1 with accounts, games (archived ones too), plays and players. */
	function oldDatabase(path: string) {
		const db = openDb(path, version1);
		// The column that migration 2 removes holds values at this version.
		const old = columns(db, 'games').filter((column) => !KEPT_GAME_COLUMNS.includes(column));
		expect(old).toHaveLength(1);

		const run = (sql: string, ...params: unknown[]) => Number(db.prepare(sql).run(...params).lastInsertRowid);
		const a = run("INSERT INTO accounts(issuer, sub) VALUES ('https://id.test', 'a')");
		const b = run("INSERT INTO accounts(issuer, sub) VALUES ('https://id.test', 'b')");
		const home = run("INSERT INTO locations(account_id, name, name_key) VALUES (?, 'Home', 'home')", a);
		const cellar = run("INSERT INTO locations(account_id, name, name_key) VALUES (?, 'Cellar', 'cellar')", a);
		const otherHome = run("INSERT INTO locations(account_id, name, name_key) VALUES (?, 'Home', 'home')", b);
		db.prepare('UPDATE accounts SET main_location_id = ? WHERE id = ?').run(home, a);
		const anna = run("INSERT INTO players(account_id, name, name_key) VALUES (?, 'Anna', 'anna')", a);
		run("INSERT INTO sessions(token_hash, account_id, expires_at) VALUES ('h', ?, '2027-01-01')", a);
		run("INSERT INTO api_keys(account_id, name, key_hash) VALUES (?, 'Key', 'kh')", a);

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
			   tags = '["Tile-laying"]', estimated = '["minPlayers","tags"]', note = 'Gift', color = 2, played_before = 1,
			   image_id = 'picture-1' WHERE id = ?`
		).run(azul);
		const catan = game(a, 'Catan', cellar);
		const archived = game(a, 'Archived', cellar, '2026-12-01T10:00:00.000Z');
		const orphan = game(a, 'No place', null, '2026-12-02T10:00:00.000Z');
		game(b, 'Azul', otherHome);

		const play = (gameId: number, account: number, locationId: number | null) =>
			run(
				"INSERT INTO plays(account_id, game_id, played_on, location_id, location_name, note) VALUES (?, ?, '2026-12-05', ?, 'Home', 'Note')",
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

	it('keeps all data, foreign keys and indexes of a database at version 1', () => {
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

		const db = openDb(path, version2);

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
		// Exactly one table and one column of `games` go away, two columns are added.
		expect(tables(db)).toEqual(
			['accounts', 'api_keys', 'games', 'locations', 'play_players', 'players', 'plays', 'sessions']
		);
		expect(tablesBefore).toHaveLength(tables(db).length + 1);
		expect(columns(db, 'games')).not.toContain(before.old);
		expect([...columns(db, 'games')].sort()).toEqual([...KEPT_GAME_COLUMNS, 'best_players', 'poor_players'].sort());
		db.close();
	});

	it('leaves the new lists empty and the games, archived ones too, as they were', () => {
		const path = join(dir, 'app.db');
		const { db: old, ids } = oldDatabase(path);
		old.close();
		const db = openDb(path, version2);

		expect(rows(db, 'SELECT best_players, poor_players FROM games')).toEqual(
			Array.from({ length: 5 }, () => ({ best_players: '[]', poor_players: '[]' }))
		);
		expect(gameRow(db, ids.azul)).toMatchObject({
			title: 'Azul',
			min_players: 2,
			max_players: 4,
			tags: '["Tile-laying"]',
			estimated: '["minPlayers","tags"]',
			image_id: 'picture-1',
			best_players: '[]',
			poor_players: '[]'
		});
		expect(gameRow(db, ids.archived)).toMatchObject({ location_id: ids.cellar, archived_at: '2026-12-01T10:00:00.000Z' });
		expect(gameRow(db, ids.orphan)).toMatchObject({ location_id: null, best_players: '[]' });
		db.close();
	});

	it('still enforces foreign keys, checks and cascades afterwards', () => {
		const path = join(dir, 'app.db');
		const { db: old, ids } = oldDatabase(path);
		old.close();
		const db = openDb(path, version2);

		// Games with plays and locations with games cannot be deleted.
		expect(() => db.prepare('DELETE FROM games WHERE id = ?').run(ids.azul)).toThrow(/FOREIGN KEY/);
		expect(() => db.prepare('DELETE FROM games WHERE id = ?').run(ids.archived)).toThrow(/FOREIGN KEY/);
		expect(() => db.prepare('DELETE FROM locations WHERE id = ?').run(ids.cellar)).toThrow(/FOREIGN KEY/);
		expect(() => db.prepare('DELETE FROM players WHERE id = ?').run(ids.anna)).toThrow(/FOREIGN KEY/);
		// A game on the shelf needs a location; the archive does not.
		expect(() =>
			db.prepare("INSERT INTO games(account_id, title, title_key) VALUES (?, 'X', 'x')").run(ids.a)
		).toThrow(/CHECK/);
		// The new columns demand valid JSON.
		expect(() =>
			db.prepare("UPDATE games SET best_players = 'not json' WHERE id = ?").run(ids.catan)
		).toThrow(/CHECK/);
		db.prepare("UPDATE games SET best_players = '[3,4]', poor_players = '[2]' WHERE id = ?").run(ids.catan);
		expect(gameRow(db, ids.catan)).toMatchObject({ best_players: '[3,4]', poor_players: '[2]' });

		// Cascades still apply: participations disappear with the play, accounts with everything of their own.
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

	it('also runs on an empty database at version 1 and unchanged when opened a second time', () => {
		const path = join(dir, 'app.db');
		openDb(path, version1).close();
		const first = openDb(path, version2);
		expect(first.pragma('user_version', { simple: true })).toBe(2);
		expect(columns(first, 'games')).toEqual(expect.arrayContaining(['best_players', 'poor_players']));
		first.close();
		const second = openDb(path, version2);
		expect(second.pragma('user_version', { simple: true })).toBe(2);
		second.close();
	});
});

describe('Migration 3: motif and eight poster colours', () => {
	let dir: string;
	beforeEach(() => {
		dir = mkdtempSync(join(tmpdir(), 'boardrobe-migration-'));
	});
	afterEach(() => {
		rmSync(dir, { recursive: true, force: true });
	});

	const version2 = migrations.filter((migration) => migration.version <= 2);
	const version3 = migrations.filter((migration) => migration.version <= 3);
	const COLORS = [1, 2, 3, 4, 5, 6, null];
	const NEW_COLORS = [3, 1, 5, 4, 8, 7, null];

	/** A database at version 2: one game per colour, all with play, picture and estimate marks, the last one archived. */
	function oldDatabase(path: string) {
		const db = openDb(path, version2);
		const run = (sql: string, ...params: unknown[]) => Number(db.prepare(sql).run(...params).lastInsertRowid);
		const account = run("INSERT INTO accounts(issuer, sub) VALUES ('https://id.test', 'a')");
		const home = run("INSERT INTO locations(account_id, name, name_key) VALUES (?, 'Home', 'home')", account);
		db.prepare('UPDATE accounts SET main_location_id = ? WHERE id = ?').run(home, account);
		const anna = run("INSERT INTO players(account_id, name, name_key) VALUES (?, 'Anna', 'anna')", account);
		const games = COLORS.map((color, index) =>
			run(
				`INSERT INTO games(account_id, title, title_key, location_id, min_players, max_players, best_players, poor_players,
				   min_minutes, max_minutes, complexity, tags, estimated, note, color, played_before, image_id, archived_at)
				 VALUES (?, ?, ?, ?, 2, 4, '[3]', '[2]', 30, 45, 'mittel', '["Tile-laying"]', '["minPlayers","tags"]', 'Note', ?, 1, ?, ?)`,
				account,
				`Game ${index}`,
				`game ${index}`,
				home,
				color,
				`picture-${index}`,
				color === null ? '2026-12-01T10:00:00.000Z' : null
			)
		);
		for (const game of games) {
			const play = run(
				"INSERT INTO plays(account_id, game_id, played_on, location_id, location_name) VALUES (?, ?, '2026-12-05', ?, 'Home')",
				account,
				game,
				home
			);
			run('INSERT INTO play_players(play_id, player_id) VALUES (?, ?)', play, anna);
		}
		return { db, account, games };
	}

	/** Everything except the colour and what migration 3 adds. */
	const everything = (db: Database) => ({
		games: (rows(db, 'SELECT * FROM games ORDER BY id') as Record<string, unknown>[]).map((row) =>
			Object.fromEntries(Object.entries(row).filter(([name]) => name !== 'color' && name !== 'motif').sort())
		),
		...Object.fromEntries(
			['accounts', 'locations', 'players', 'plays', 'play_players'].map((table) => [table, rows(db, `SELECT * FROM ${table}`)])
		),
		indexes: indexes(db),
		tables: tables(db),
		foreignKeys: ['games', 'plays', 'play_players', 'accounts'].map((table) => foreignKeys(db, table))
	});

	it('converts chosen colours, leaves the motif empty and everything else as it was', () => {
		const path = join(dir, 'app.db');
		const old = oldDatabase(path);
		const before = everything(old.db);
		const columnsBefore = columns(old.db, 'games');
		expect(old.db.pragma('user_version', { simple: true })).toBe(2);
		old.db.close();

		const db = openDb(path, version3);
		expect(db.pragma('user_version', { simple: true })).toBe(3);
		expect(db.prepare('SELECT color FROM games ORDER BY id').pluck().all()).toEqual(NEW_COLORS);
		expect(db.prepare('SELECT DISTINCT motif FROM games').pluck().all()).toEqual([null]);
		expect(everything(db)).toEqual(before);
		expect([...columns(db, 'games')].sort()).toEqual([...columnsBefore, 'motif'].sort());
		expect(db.pragma('foreign_key_check')).toEqual([]);
		expect(db.pragma('integrity_check', { simple: true })).toBe('ok');
		expect(db.pragma('foreign_keys', { simple: true })).toBe(1);
		db.close();
	});

	it('then rejects colours outside 1 to 8 and unknown motifs', () => {
		const path = join(dir, 'app.db');
		const old = oldDatabase(path);
		old.db.close();
		const db = openDb(path, version3);
		const set = (column: string, value: unknown) => () =>
			db.prepare(`UPDATE games SET ${column} = ? WHERE id = ?`).run(value, old.games[0]);
		for (const color of [0, 9]) expect(set('color', color)).toThrow(/CHECK/);
		for (const color of [1, 8, null]) expect(set('color', color)).not.toThrow();
		expect(set('motif', 'dragon')).toThrow(/CHECK/);
		for (const motif of [...Object.keys(MOTIF_VALUES), null]) expect(set('motif', motif)).not.toThrow();
		db.close();
	});
});

describe('Migration 4: English values for complexity and motif', () => {
	let dir: string;
	beforeEach(() => {
		dir = mkdtempSync(join(tmpdir(), 'boardrobe-migration-'));
	});
	afterEach(() => {
		rmSync(dir, { recursive: true, force: true });
	});

	const version3 = migrations.filter((migration) => migration.version <= 3);
	const version4 = migrations.filter((migration) => migration.version <= 4);
	// One game per old motif and one without any; the complexities are spread over the games.
	const oldMotifs = [...Object.keys(MOTIF_VALUES), null];
	const oldComplexities = oldMotifs.map((_, index) => [...Object.keys(COMPLEXITY_VALUES), null][index % 4]);
	const english = (values: Record<string, string>, old: string | null) => (old === null ? null : values[old]);

	/** A database at version 3: every old value, with players, plays, pictures and estimate marks; the last game is archived. */
	function oldDatabase(path: string) {
		const db = openDb(path, version3);
		const run = (sql: string, ...params: unknown[]) => Number(db.prepare(sql).run(...params).lastInsertRowid);
		const account = run("INSERT INTO accounts(issuer, sub) VALUES ('https://id.test', 'a')");
		const home = run("INSERT INTO locations(account_id, name, name_key) VALUES (?, 'Home', 'home')", account);
		db.prepare('UPDATE accounts SET main_location_id = ? WHERE id = ?').run(home, account);
		const anna = run("INSERT INTO players(account_id, name, name_key) VALUES (?, 'Anna', 'anna')", account);
		const games = oldMotifs.map((motif, index) =>
			run(
				`INSERT INTO games(id, account_id, title, title_key, location_id, min_players, max_players, best_players, poor_players,
				   min_minutes, max_minutes, complexity, motif, tags, estimated, note, color, played_before, image_id, archived_at)
				 VALUES (?, ?, ?, ?, ?, 2, 4, '[3]', '[2]', 30, 45, ?, ?, '["mittel","berge"]', '["complexity","tags"]', 'leicht', ?, 1, ?, ?)`,
				// Ids with gaps, as they arise when games are deleted.
				100 + index * 3,
				account,
				`Game ${index}`,
				`game ${index}`,
				home,
				oldComplexities[index],
				motif,
				(index % 8) + 1,
				`picture-${index}`,
				motif === null ? '2026-12-01T10:00:00.000Z' : null
			)
		);
		for (const game of games) {
			const play = run(
				"INSERT INTO plays(account_id, game_id, played_on, location_id, location_name) VALUES (?, ?, '2026-12-05', ?, 'Home')",
				account,
				game,
				home
			);
			run('INSERT INTO play_players(play_id, player_id) VALUES (?, ?)', play, anna);
		}
		return { db, games };
	}

	/** Everything except the two converted columns. */
	const everything = (db: Database) => ({
		games: (rows(db, 'SELECT * FROM games ORDER BY id') as Record<string, unknown>[]).map((row) =>
			Object.fromEntries(Object.entries(row).filter(([name]) => name !== 'complexity' && name !== 'motif').sort())
		),
		...Object.fromEntries(
			['accounts', 'locations', 'players', 'plays', 'play_players'].map((table) => [table, rows(db, `SELECT * FROM ${table}`)])
		),
		indexes: indexes(db),
		tables: tables(db),
		columns: columns(db, 'games').sort(),
		foreignKeys: ['games', 'plays', 'play_players', 'accounts'].map((table) => foreignKeys(db, table))
	});

	it('converts every old value, keeps NULL and leaves all other data, ids and foreign keys as they were', () => {
		const path = join(dir, 'app.db');
		const old = oldDatabase(path);
		const before = everything(old.db);
		expect(old.db.pragma('user_version', { simple: true })).toBe(3);
		old.db.close();

		const db = openDb(path, version4);
		expect(db.pragma('user_version', { simple: true })).toBe(4);
		expect(rows(db, 'SELECT id, complexity, motif FROM games ORDER BY id')).toEqual(
			old.games.map((id, index) => ({
				id,
				complexity: english(COMPLEXITY_VALUES, oldComplexities[index]),
				motif: english(MOTIF_VALUES, oldMotifs[index])
			}))
		);
		expect(everything(db)).toEqual(before);
		expect(db.pragma('foreign_key_check')).toEqual([]);
		expect(db.pragma('integrity_check', { simple: true })).toBe('ok');
		expect(db.pragma('foreign_keys', { simple: true })).toBe(1);
		db.close();
	});

	it('then rejects the old values and everything unknown', () => {
		const path = join(dir, 'app.db');
		const old = oldDatabase(path);
		old.db.close();
		const db = openDb(path, version4);
		const set = (column: string, value: unknown) => () =>
			db.prepare(`UPDATE games SET ${column} = ? WHERE id = ?`).run(value, old.games[0]);
		for (const complexity of [...Object.keys(COMPLEXITY_VALUES), 'extreme', '']) {
			expect(set('complexity', complexity), complexity).toThrow(/CHECK/);
		}
		for (const motif of ['berge', 'zug', 'dragon', '']) expect(set('motif', motif), motif).toThrow(/CHECK/);
		db.close();
	});
});

describe('Migration 5: further details of a game', () => {
	it('keeps every row with its plays and players, and the new details start empty', () => {
		const db = openDb(':memory:', migrations.filter(({ version }) => version <= 4));
		const account = db.prepare("INSERT INTO accounts(issuer, sub) VALUES ('https://id.test', 'a')").run().lastInsertRowid;
		const location = db
			.prepare("INSERT INTO locations(account_id, name, name_key) VALUES (?, 'Home', 'home')")
			.run(account).lastInsertRowid;
		const add = db.prepare(
			`INSERT INTO games(account_id, title, title_key, location_id, complexity, tags, estimated, note)
			 VALUES (?, ?, ?, ?, ?, '["Drafting"]', '["complexity"]', 'Expansions: Leaders, Cities')`
		);
		const games = [...COMPLEXITIES, null].map((complexity, index) =>
			Number(add.run(account, `Game ${index}`, `game ${index}`, location, complexity).lastInsertRowid)
		);
		const play = db
			.prepare("INSERT INTO plays(account_id, game_id, played_on) VALUES (?, ?, '2026-12-01')")
			.run(account, games[0]).lastInsertRowid;
		const player = db
			.prepare("INSERT INTO players(account_id, name, name_key) VALUES (?, 'Anna', 'anna')")
			.run(account).lastInsertRowid;
		db.prepare('INSERT INTO play_players(play_id, player_id) VALUES (?, ?)').run(play, player);
		const others = () => ['plays', 'players', 'play_players', 'locations'].map((table) => rows(db, `SELECT * FROM ${table}`));
		const withoutTags = () =>
			(rows(db, 'SELECT * FROM games ORDER BY id') as Record<string, unknown>[]).map(({ tags: _, ...game }) => game);
		const before = { games: withoutTags(), others: others() };

		migrate(db, migrations.filter(({ version }) => version <= 5));
		const after = rows(db, 'SELECT * FROM games ORDER BY id') as object[];
		expect(after).toEqual(before.games.map((game) => expect.objectContaining(game)));
		expect(others()).toEqual(before.others);
		for (const game of after) {
			expect(game).toMatchObject({ weight: null, bgg_url: null, mode: null, feel: '[]' });
		}
		expect(rows(db, 'SELECT * FROM game_explainers')).toEqual([]);
		expect(db.pragma('foreign_key_check')).toEqual([]);
		expect(db.pragma('integrity_check', { simple: true })).toBe('ok');
		db.close();
	});

	it('turns every tag into a category, once per account and key, in the order of the tags', () => {
		const db = openDb(':memory:', migrations.filter(({ version }) => version <= 4));
		const accounts = ['a', 'b', 'without games'].map((sub) =>
			Number(db.prepare("INSERT INTO accounts(issuer, sub) VALUES ('https://id.test', ?)").run(sub).lastInsertRowid)
		);
		const add = (account: number, title: string, tags: string[], estimated: string[] = []) =>
			Number(
				db
					.prepare(
						"INSERT INTO games(account_id, title, title_key, tags, estimated, archived_at) VALUES (?, ?, ?, ?, ?, '2026-12-01T10:00:00.000Z')"
					)
					.run(accounts[account], title, title, JSON.stringify(tags), JSON.stringify(estimated)).lastInsertRowid
			);
		const wonders = add(0, 'wonders', ['Kartenspiel', 'Drafting', 'Antike'], ['minPlayers', 'complexity', 'tags']);
		// Differs only in case, also beyond ASCII, and from the start list.
		const second = add(0, 'second', ['WÜRFEL', 'family', 'drafting'], ['minPlayers']);
		const third = add(0, 'third', ['Würfel']);
		const none = add(0, 'none', [], ['complexity']);
		const other = add(1, 'other', ['Drafting']);

		migrate(db, migrations.filter(({ version }) => version <= 5));
		const of = (game: number) =>
			names(
				db,
				`SELECT c.name FROM game_categories gc JOIN categories c ON c.id = gc.category_id
				 WHERE gc.game_id = ? ORDER BY gc.position`,
				game
			);
		expect(of(wonders)).toEqual(['Kartenspiel', 'Drafting', 'Antike']);
		expect(of(second)).toEqual(['WÜRFEL', 'Family', 'Drafting']);
		expect(of(third)).toEqual(['WÜRFEL']);
		expect(of(none)).toEqual([]);
		expect(of(other)).toEqual(['Drafting']);

		const list = (account: number) => names(db, 'SELECT name FROM categories WHERE account_id = ? ORDER BY id', accounts[account]);
		expect(list(0)).toEqual([...START_CATEGORIES, 'Kartenspiel', 'Drafting', 'Antike', 'WÜRFEL']);
		expect(list(1)).toEqual([...START_CATEGORIES, 'Drafting']);
		expect(list(2)).toEqual(START_CATEGORIES);
		// No category of another account.
		expect(
			rows(
				db,
				`SELECT 1 FROM game_categories gc JOIN categories c ON c.id = gc.category_id JOIN games g ON g.id = gc.game_id
				 WHERE c.account_id <> g.account_id`
			)
		).toEqual([]);

		const estimated = (game: number) => JSON.parse(names(db, 'SELECT estimated FROM games WHERE id = ?', game)[0]);
		expect([wonders, second, none].map(estimated)).toEqual([
			['minPlayers', 'complexity', 'categories'],
			['minPlayers'],
			['complexity']
		]);
		expect(columns(db, 'games')).not.toContain('tags');
		expect(getGame(newest(db), ownerOf(accounts[0]), wonders)).toMatchObject({
			categories: [],
			tags: ['Kartenspiel', 'Drafting', 'Antike'],
			estimated: ['minPlayers', 'complexity', 'tags']
		});
		expect(db.pragma('foreign_key_check')).toEqual([]);
		expect(db.pragma('integrity_check', { simple: true })).toBe('ok');
		db.close();
	});
});

describe('Migration 6: expansions', () => {
	it('adds two empty tables and leaves everything else as it is', () => {
		const db = openDb(':memory:', migrations.filter(({ version }) => version <= 5));
		const account = db.prepare("INSERT INTO accounts(issuer, sub) VALUES ('https://id.test', 'a')").run().lastInsertRowid;
		const game = db
			.prepare("INSERT INTO games(account_id, title, title_key, note, archived_at) VALUES (?, 'Azul', 'azul', 'Note', '2026-12-01T10:00:00.000Z')")
			.run(account).lastInsertRowid;
		db.prepare("INSERT INTO plays(account_id, game_id, played_on) VALUES (?, ?, '2026-12-01')").run(account, game);
		const old = tables(db);
		const everything = () => old.map((table) => rows(db, `SELECT * FROM ${table}`));
		const before = everything();
		migrate(db, migrations.filter(({ version }) => version <= 6));
		expect(everything()).toEqual(before);
		expect(tables(db).filter((table) => !old.includes(table))).toEqual(['expansions', 'play_expansions']);
		expect(getGame(newest(db), ownerOf(Number(account)), Number(game)).expansions).toEqual([]);
		expect(db.pragma('foreign_key_check')).toEqual([]);
		db.close();
	});
});

describe('Migration 8: tags again, several locations', () => {
	it('turns everything outside the start list back into a tag, with order and marks', () => {
		const db = openDb(':memory:', migrations.filter(({ version }) => version <= 4));
		const [a, b] = ['a', 'b'].map((sub) =>
			Number(db.prepare("INSERT INTO accounts(issuer, sub) VALUES ('https://id.test', ?)").run(sub).lastInsertRowid)
		);
		const home = Number(db.prepare("INSERT INTO locations(account_id, name, name_key) VALUES (?, 'Home', 'home')").run(a).lastInsertRowid);
		const add = (account: number, tags: string[], estimated: string[]) =>
			Number(
				db
					.prepare("INSERT INTO games(account_id, title, title_key, location_id, tags, estimated, archived_at) VALUES (?, 'G', 'g', ?, ?, ?, '2026-12-01T10:00:00.000Z')")
					.run(account, account === a ? home : null, JSON.stringify(tags), JSON.stringify(estimated)).lastInsertRowid
			);
		const mixed = add(a, ['Würfel', 'FAMILY', 'Drafting'], ['minPlayers', 'tags']);
		const only = add(a, ['Strategy'], ['tags']);
		const other = add(b, ['Drafting'], ['complexity', 'tags']);
		migrate(db, migrations);
		expect(getGame(db, ownerOf(a), mixed)).toMatchObject({
			categories: ['Family'],
			tags: ['Würfel', 'Drafting'],
			estimated: ['minPlayers', 'categories', 'tags'],
			locationId: home,
			locationIds: [home]
		});
		expect(getGame(db, ownerOf(a), only)).toMatchObject({ categories: ['Strategy'], tags: [], estimated: ['categories'] });
		expect(getGame(db, ownerOf(b), other)).toMatchObject({ categories: [], tags: ['Drafting'], estimated: ['complexity', 'tags'], locationIds: [] });
		const lists = (table: string) => [a, b].map((account) => names(db, `SELECT name FROM ${table} WHERE account_id = ? ORDER BY id`, account));
		expect(lists('categories')).toEqual([START_CATEGORIES, START_CATEGORIES]);
		expect(lists('tags')).toEqual([['Würfel', 'Drafting'], ['Drafting']]);
		expect(db.pragma('foreign_key_check')).toEqual([]);
		db.close();
	});
});

describe('Migration 7: how a play went', () => {
	const before7 = () => {
		const db = openDb(':memory:', migrations.filter(({ version }) => version <= 6));
		const account = db.prepare("INSERT INTO accounts(issuer, sub) VALUES ('https://id.test', 'a')").run().lastInsertRowid;
		const game = db
			.prepare("INSERT INTO games(account_id, title, title_key, archived_at) VALUES (?, 'Azul', 'azul', '2026-12-01T10:00:00.000Z')")
			.run(account).lastInsertRowid;
		for (const [day, note] of [['2026-12-01', 'Close'], ['2026-12-02', null]]) {
			db.prepare('INSERT INTO plays(account_id, game_id, played_on, note) VALUES (?, ?, ?, ?)').run(account, game, day, note);
		}
		return { db, account: Number(account) };
	};

	it('leaves existing plays as they are, without an answer', () => {
		const { db, account } = before7();
		const others = tables(db).filter((table) => table !== 'plays');
		const everything = () => others.map((table) => rows(db, `SELECT * FROM ${table}`));
		const [plays, rest] = [rows(db, 'SELECT * FROM plays') as object[], everything()];
		migrate(db, migrations.filter(({ version }) => version <= 7));
		expect(rows(db, 'SELECT * FROM plays')).toEqual(plays.map((play) => ({ ...play, outcome: null, outcome_reasons: '[]' })));
		expect(everything()).toEqual(rest);
		expect(listPlays(newest(db), ownerOf(account), {})).toMatchObject([
			{ playedOn: '2026-12-02', note: null, outcome: null, outcomeReasons: [] },
			{ playedOn: '2026-12-01', note: 'Close', outcome: null, outcomeReasons: [] }
		]);
		expect(db.pragma('foreign_key_check')).toEqual([]);
		expect(db.pragma('integrity_check', { simple: true })).toBe('ok');
		db.close();
	});

	it('accepts exactly the answers that the app knows, and reasons only with “didn’t fit”', () => {
		const { db } = before7();
		newest(db);
		const set = (outcome: string | null, reasons = '[]') => () =>
			db.prepare('UPDATE plays SET outcome = ?, outcome_reasons = ?').run(outcome, reasons);
		for (const outcome of [...OUTCOMES, null]) expect(set(outcome)).not.toThrow();
		expect(set('bad')).toThrow(/CHECK/);
		expect(set('didnt_fit', '["too_long"]')).not.toThrow();
		expect(set('didnt_fit', 'no JSON')).toThrow(/CHECK|JSON/);
		for (const outcome of ['great', 'okay', null]) expect(set(outcome, '["too_long"]')).toThrow(/CHECK/);
		db.close();
	});
});

describe('Migration 9: guests', () => {
	it('leaves all plays as they are, and all players are regular ones', () => {
		const db = openDb(':memory:', migrations.filter(({ version }) => version <= 8));
		const account = Number(db.prepare("INSERT INTO accounts(issuer, sub) VALUES ('https://id.test', 'a')").run().lastInsertRowid);
		const game = db
			.prepare("INSERT INTO games(account_id, title, title_key, archived_at) VALUES (?, 'Azul', 'azul', '2026-12-01T10:00:00.000Z')")
			.run(account).lastInsertRowid;
		const play = db.prepare("INSERT INTO plays(account_id, game_id, played_on) VALUES (?, ?, '2026-12-01')").run(account, game).lastInsertRowid;
		const player = Number(db.prepare("INSERT INTO players(account_id, name, name_key) VALUES (?, 'Anna', 'anna')").run(account).lastInsertRowid);
		db.prepare('INSERT INTO play_players(play_id, player_id) VALUES (?, ?)').run(play, player);
		const before = ['plays', 'play_players'].map((table) => rows(db, `SELECT * FROM ${table}`));
		migrate(db, migrations.filter(({ version }) => version <= 9));
		expect(['plays', 'play_players'].map((table) => rows(db, `SELECT * FROM ${table}`))).toEqual(before);
		newest(db);
		expect(allPlayers(db, ownerOf(account))).toEqual([{ id: player, name: 'Anna', regular: true }]);
		expect(newestPlays(db, ownerOf(account))).toMatchObject([{ players: [{ id: player, name: 'Anna' }], guests: [] }]);
		expect(db.pragma('foreign_key_check')).toEqual([]);
		db.close();
	});
});

describe('Migration 10: who won', () => {
	it('leaves all plays, players and guests as they are, without a winner', () => {
		const db = openDb(':memory:', migrations.filter(({ version }) => version <= 9));
		const account = Number(db.prepare("INSERT INTO accounts(issuer, sub) VALUES ('https://id.test', 'a')").run().lastInsertRowid);
		const game = db
			.prepare("INSERT INTO games(account_id, title, title_key, mode, archived_at) VALUES (?, 'Pandemic', 'pandemic', 'cooperative', '2026-12-01T10:00:00.000Z')")
			.run(account).lastInsertRowid;
		const play = db.prepare("INSERT INTO plays(account_id, game_id, played_on, outcome) VALUES (?, ?, '2026-12-01', 'great')").run(account, game).lastInsertRowid;
		const player = db.prepare("INSERT INTO players(account_id, name, name_key) VALUES (?, 'Anna', 'anna')").run(account).lastInsertRowid;
		db.prepare('INSERT INTO play_players(play_id, player_id) VALUES (?, ?)').run(play, player);
		db.prepare("INSERT INTO play_guests(play_id, name) VALUES (?, 'Jonas')").run(play);
		const read = () => ['plays', 'play_players', 'play_guests'].map((table) => rows(db, `SELECT * FROM ${table}`) as object[]);
		const [plays, players, guests] = read();
		migrate(db, migrations.filter(({ version }) => version <= 10));
		expect(read()).toEqual([
			plays.map((row) => ({ ...row, won: null })),
			players.map((row) => ({ ...row, won: 0 })),
			guests.map((row) => ({ ...row, won: 0 }))
		]);
		expect(newestPlays(newest(db), ownerOf(account))).toMatchObject([{ winners: [], won: null, outcome: 'great' }]);
		for (const table of ['plays', 'play_players', 'play_guests']) {
			expect(() => db.prepare(`UPDATE ${table} SET won = 2`).run(), table).toThrow(/CHECK/);
		}
		expect(db.pragma('foreign_key_check')).toEqual([]);
		expect(db.pragma('integrity_check', { simple: true })).toBe('ok');
		db.close();
	});
});

describe('Migration 11: keys that expire', () => {
	it('leaves all keys as they are, without an end, and they still work', () => {
		const db = openDb(':memory:', migrations.filter(({ version }) => version <= 10));
		const account = Number(db.prepare("INSERT INTO accounts(issuer, sub) VALUES ('https://id.test', 'a')").run().lastInsertRowid);
		const secret = `brb_${'A'.repeat(43)}`;
		const add = db.prepare('INSERT INTO api_keys(account_id, name, key_hash, read_only, last_used_at) VALUES (?, ?, ?, ?, ?)');
		add.run(account, 'Script', createHash('sha256').update(secret).digest('hex'), 1, '2026-12-01T10:00:00.000Z');
		add.run(account, 'Other', 'kh', 0, null);
		const before = rows(db, 'SELECT * FROM api_keys') as object[];
		migrate(db, migrations.filter(({ version }) => version <= 11));
		expect(rows(db, 'SELECT * FROM api_keys')).toEqual(
			before.map((row) => ({ ...row, expires_on: null, rotated_at: null, previous_hash: null }))
		);
		expect(callerForKey(newest(db), secret, new Date('2099-01-01'))).toEqual({ owner: ownerOf(account), readOnly: true });
		expect(db.pragma('integrity_check', { simple: true })).toBe('ok');
		db.close();
	});
});

describe('Migration 12: the language of an account', () => {
	it('keeps English for everybody who is already there; new accounts follow their browser', () => {
		const db = openDb(':memory:', migrations.filter(({ version }) => version <= 11));
		const add = (sub: string) => ownerOf(Number(db.prepare("INSERT INTO accounts(issuer, sub) VALUES ('https://id.test', ?)").run(sub).lastInsertRowid));
		const there = [add('a'), add('b')];
		db.prepare("INSERT INTO locations(account_id, name, name_key) VALUES (?, 'Home', 'home')").run(accountOf(there[0]));
		const before = rows(db, 'SELECT * FROM accounts') as object[];
		migrate(db, migrations.filter(({ version }) => version <= 12));
		expect(rows(db, 'SELECT * FROM accounts')).toEqual(before.map((row) => ({ ...row, language: 'en' })));
		for (const owner of there) expect(chosenLanguage(newest(db), owner)).toBe('en');
		expect(chosenLanguage(db, add('c'))).toBeNull();
		expect(rows(db, 'SELECT name FROM locations')).toEqual([{ name: 'Home' }]);
		expect(db.pragma('foreign_key_check')).toEqual([]);
		expect(db.pragma('integrity_check', { simple: true })).toBe('ok');
		db.close();
	});
});

describe('Migration 13: the notes an account has seen', () => {
	it('points everybody who is already there to the notes and changes nothing else', () => {
		const db = openDb(':memory:', migrations.filter(({ version }) => version <= 12));
		const id = Number(db.prepare("INSERT INTO accounts(issuer, sub, language) VALUES ('https://id.test', 'a', 'de')").run().lastInsertRowid);
		db.prepare("INSERT INTO locations(account_id, name, name_key) VALUES (?, 'Home', 'home')").run(id);
		const before = rows(db, 'SELECT * FROM accounts') as object[];
		migrate(db, migrations.filter(({ version }) => version <= 13));
		expect(rows(db, 'SELECT * FROM accounts')).toEqual(before.map((row) => ({ ...row, news_seen: null })));
		expect(hasNews(newest(db), ownerOf(id))).toBe(true);
		expect(rows(db, 'SELECT name FROM locations')).toEqual([{ name: 'Home' }]);
		expect(db.pragma('foreign_key_check')).toEqual([]);
		expect(db.pragma('integrity_check', { simple: true })).toBe('ok');
		db.close();
	});
});

describe('Migration 14: links to the shelf', () => {
	it('adds an empty table, leaves everything else as it is, and links go with their account', () => {
		const db = openDb(':memory:', migrations.filter(({ version }) => version <= 13));
		const add = (sub: string) => Number(db.prepare("INSERT INTO accounts(issuer, sub) VALUES ('https://id.test', ?)").run(sub).lastInsertRowid);
		const [a, b] = [add('a'), add('b')];
		db.prepare("INSERT INTO locations(account_id, name, name_key) VALUES (?, 'Home', 'home')").run(a);
		db.prepare("INSERT INTO games(account_id, title, title_key, archived_at) VALUES (?, 'Azul', 'azul', '2026-12-01T10:00:00.000Z')").run(a);
		db.prepare("INSERT INTO api_keys(account_id, name, key_hash) VALUES (?, 'Key', 'kh')").run(a);
		const tables = ['accounts', 'locations', 'games', 'api_keys'];
		const all = () => tables.map((table) => rows(db, `SELECT * FROM ${table}`));
		const before = all();
		migrate(db, migrations.filter(({ version }) => version <= 14));
		expect(all()).toEqual(before);
		expect(rows(db, 'SELECT * FROM share_links')).toEqual([]);
		// Nobody’s shelf is public because of the update, and from now on both can share.
		const link = db.prepare("INSERT INTO share_links(account_id, token_hash, created_at) VALUES (?, ?, '2026-12-20T10:00:00.000Z')");
		link.run(a, 'one');
		link.run(b, 'two');
		expect(() => link.run(b, 'one')).toThrow(/UNIQUE/);
		expect(() => link.run(999, 'three')).toThrow(/FOREIGN KEY/);
		db.prepare('DELETE FROM accounts WHERE id = ?').run(b);
		expect(rows(db, 'SELECT account_id, token_hash, note, shown_name, expires_on FROM share_links')).toEqual([
			{ account_id: a, token_hash: 'one', note: null, shown_name: null, expires_on: null }
		]);
		expect(db.pragma('foreign_key_check')).toEqual([]);
		expect(db.pragma('integrity_check', { simple: true })).toBe('ok');
		db.close();
	});
});

it('the newest version accepts exactly the complexities, motifs and modes that the app knows', () => {
	const db = openDb(':memory:');
	const account = db.prepare("INSERT INTO accounts(issuer, sub) VALUES ('https://id.test', 'a')").run().lastInsertRowid;
	const game = db
		.prepare("INSERT INTO games(account_id, title, title_key, archived_at) VALUES (?, 'Azul', 'azul', '2026-12-01T10:00:00.000Z')")
		.run(account).lastInsertRowid;
	const set = (column: string, value: unknown) => () =>
		db.prepare(`UPDATE games SET ${column} = ? WHERE id = ?`).run(value, game);
	for (const complexity of [...COMPLEXITIES, null]) expect(set('complexity', complexity)).not.toThrow();
	for (const motif of [...MOTIFS, null]) expect(set('motif', motif)).not.toThrow();
	for (const mode of [...MODES, null]) expect(set('mode', mode)).not.toThrow();

	// The other way round: no check allows a value that the app does not know.
	const sql = db.prepare("SELECT sql FROM sqlite_master WHERE name = 'games'").pluck().get() as string;
	const allowed = (column: string) =>
		[...new RegExp(`"?${column}"? IN \\(([^)]*)\\)`).exec(sql)![1].matchAll(/'([^']*)'/g)].map((match) => match[1]);
	expect(allowed('complexity')).toEqual([...COMPLEXITIES]);
	expect(allowed('motif')).toEqual([...MOTIFS]);
	expect(allowed('mode')).toEqual([...MODES]);
	db.close();
});

it('an old database goes all the way to the newest version, and the domain logic reads its games', () => {
	const db = openDb(':memory:', migrations.filter((migration) => migration.version === 1));
	const account = db.prepare("INSERT INTO accounts(issuer, sub) VALUES ('https://id.test', 'a')").run().lastInsertRowid;
	const game = db
		.prepare(
			"INSERT INTO games(account_id, title, title_key, color, complexity, archived_at) VALUES (?, 'Azul', 'azul', 2, 'mittel', '2026-12-01T10:00:00.000Z')"
		)
		.run(account).lastInsertRowid;
	migrate(db, migrations);
	expect(db.pragma('user_version', { simple: true })).toBe(Math.max(...migrations.map(({ version }) => version)));
	expect(getGame(db, ownerOf(Number(account)), Number(game))).toMatchObject({ title: 'Azul', color: 1, complexity: 'medium', motif: null, bestPlayers: [] });
	db.close();
});
