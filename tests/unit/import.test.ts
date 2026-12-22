import { beforeEach, describe, expect, it, vi } from 'vitest';
import { archiveGame, createGame, getGame, searchGames } from '#lib/server/domain/games.js';
import { importGames, type ImportResult } from '#lib/server/domain/import.js';
import { createLocation, listLocations } from '#lib/server/domain/locations.js';
import { TITLE_MAX } from '#lib/shared/types.js';
import { testDb } from '../support/db.js';
import { expectDomainError } from '../support/domain.js';

let fx: ReturnType<typeof testDb>;
let home: number;
let cellar: number;
beforeEach(() => {
	fx = testDb();
	home = createLocation(fx.db, fx.a, 'Home');
	cellar = createLocation(fx.db, fx.a, 'Cellar');
});

const gameCount = (account = fx.a) =>
	(fx.db.prepare('SELECT COUNT(*) AS n FROM games WHERE account_id = ?').get(account.accountId) as { n: number }).n;
const run = (rows: unknown[], dryRun = false, account = fx.a) =>
	importGames(fx.db, account, rows, dryRun);
const row = (title: string, location = 'Home', extra: Record<string, unknown> = {}) => ({
	title,
	location,
	...extra
});
const statuses = (result: ImportResult) => result.rows.map((r) => r.status);
/** Result without the ids of the new games, so that dry run and real run can be compared. */
const withoutIds = (result: ImportResult) => result.rows.map(({ gameId: _gameId, ...rest }) => rest);
const failingInsert = (title: string) =>
	fx.db.exec(
		`CREATE TRIGGER fail_insert BEFORE INSERT ON games WHEN NEW.title = '${title}'
		 BEGIN SELECT RAISE(ABORT, 'Disruption'); END`
	);

describe('Limits', () => {
	it('accepts 200 rows', () => {
		const rows = Array.from({ length: 200 }, (_, i) => row(`Game ${i}`));
		const result = run(rows);
		expect(result.rows).toHaveLength(200);
		expect(result.rows.every((r) => r.status === 'created')).toBe(true);
		expect(gameCount()).toBe(200);
	});

	it('rejects 201 rows and creates nothing', () => {
		const rows = Array.from({ length: 201 }, (_, i) => row(`Game ${i}`));
		expectDomainError(() => run(rows), 'invalid', 'rows');
		expectDomainError(() => run(rows, true), 'invalid', 'rows');
		expect(gameCount()).toBe(0);
	});

	it('rejects input that is not a list or has no yes/no for the dry run', () => {
		expectDomainError(() => run({ title: 'Azul' } as unknown as unknown[]), 'invalid', 'rows');
		expectDomainError(() => run(null as unknown as unknown[]), 'invalid', 'rows');
		expectDomainError(() => run([], 'yes' as unknown as boolean), 'invalid', 'dryRun');
		expect(gameCount()).toBe(0);
	});

	it('returns an empty result for an empty list', () => {
		expect(run([])).toEqual({ dryRun: false, rows: [] });
		expect(run([], true)).toEqual({ dryRun: true, rows: [] });
	});
});

describe('Creating', () => {
	it('creates games at the named location and reports id and title', () => {
		const result = run([row('Azul'), row('Catan', 'Cellar')]);
		expect(result.dryRun).toBe(false);
		const [azul, catan] = result.rows;
		expect(azul).toEqual({ index: 0, title: 'Azul', status: 'created', gameId: expect.any(Number) });
		expect(catan).toEqual({ index: 1, title: 'Catan', status: 'created', gameId: expect.any(Number) });
		expect(getGame(fx.db, fx.a, azul.gameId as number)).toMatchObject({ title: 'Azul', locationId: home });
		expect(getGame(fx.db, fx.a, catan.gameId as number)).toMatchObject({ title: 'Catan', locationId: cellar });
	});

	it('stores all details of the row like createGame', () => {
		const full = {
			minPlayers: 2,
			maxPlayers: 4,
			minMinutes: 30,
			maxMinutes: 45,
			complexity: 'medium',
			categories: ['Tile-laying', 'tile-laying'],
			note: 'With expansion',
			color: 8,
			motif: 'tiles',
			playedBefore: false,
			bestPlayers: [4, 3, 4],
			poorPlayers: [2],
			estimated: ['maxPlayers', 'bestPlayers', 'poorPlayers', 'categories']
		};
		const [result] = run([row('  Azul ', ' home ', full)]).rows;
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
			estimated: ['maxPlayers', 'bestPlayers', 'poorPlayers', 'categories']
		});
	});

	it('stores the motif and reports an unknown one in the row', () => {
		const result = run([row('Azul', 'Home', { motif: 'cauldron' }), row('Catan', 'Home', { motif: 'dragon' })]);
		expect(statuses(result)).toEqual(['created', 'error']);
		expect(getGame(fx.db, fx.a, result.rows[0].gameId as number).motif).toBe('cauldron');
		expect(result.rows[1].message).toMatch(/motif[^]*mountains[^]*train/);
	});

	it('accepts both lists of recommended player counts, also in the dry run', () => {
		const rows = [row('Azul', 'Home', { minPlayers: 2, maxPlayers: 4, bestPlayers: [3], poorPlayers: [2] })];
		expect(statuses(run(rows, true))).toEqual(['created']);
		expect(gameCount()).toBe(0);
		const [result] = run(rows).rows;
		expect(getGame(fx.db, fx.a, result.gameId as number)).toMatchObject({ bestPlayers: [3], poorPlayers: [2] });
	});

	it('finds the location through textKey: upper and lower case, whitespace, Unicode', () => {
		const umlaut = createLocation(fx.db, fx.a, 'Küche');
		const result = run([row('A', 'CELLAR'), row('B', '  cellar  '), row('C', 'Ku\u0308che')]);
		expect(statuses(result)).toEqual(['created', 'created', 'created']);
		expect(getGame(fx.db, fx.a, result.rows[0].gameId as number).locationId).toBe(cellar);
		expect(getGame(fx.db, fx.a, result.rows[2].gameId as number).locationId).toBe(umlaut);
	});

	it('counts index from zero, in the order of the input', () => {
		const result = run([row('C'), row('A'), row('B')]);
		expect(result.rows.map((r) => [r.index, r.title])).toEqual([
			[0, 'C'],
			[1, 'A'],
			[2, 'B']
		]);
	});
});

describe('Dry run', () => {
	const mixed = () => [
		row('Azul'),
		row('Catan', 'Cellar'),
		row('azul'),
		row('Azul', 'Cellar'),
		row('Wizard', 'Garage'),
		null,
		row('Pandemic', 'Home', { minPlayers: 0 }),
		row('Zug um Zug')
	];

	it('returns the same statuses and messages as the real run and changes nothing', () => {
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

	it('leaves every table of the database unchanged', () => {
		const ids = createGame(fx.db, fx.a, { title: 'Catan', locationId: home }).id;
		archiveGame(fx.db, fx.a, ids);
		createGame(fx.db, fx.b, { title: 'Other', locationId: createLocation(fx.db, fx.b, 'Elsewhere') });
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
		// The real run afterwards begins with the same id, as if the dry run had never happened.
		const first = run([row('New')]).rows[0].gameId;
		expect(first).toBe(Number(fx.db.prepare('SELECT MAX(id) FROM games').pluck().get()));
		expect(fx.db.prepare('SELECT COUNT(*) FROM games WHERE id > ?').pluck().get(first)).toBe(0);
	});

	it('creates neither games nor locations', () => {
		run(mixed(), true);
		expect(listLocations(fx.db, fx.a).map((l) => l.name)).toEqual(['Home', 'Cellar']);
		expect(gameCount()).toBe(0);
	});

	it('recognises repetitions within the request like the real run', () => {
		const result = run([row('Azul'), row('Azul')], true);
		expect(statuses(result)).toEqual(['created', 'duplicate']);
	});

	it('also throws an unexpected error in the dry run and changes nothing', () => {
		failingInsert('Boom');
		expect(() => run([row('Azul'), row('Boom')], true)).toThrow('Disruption');
		expect(gameCount()).toBe(0);
	});
});

describe('Duplicates', () => {
	beforeEach(() => {
		createGame(fx.db, fx.a, { title: 'Flügelschlag', locationId: home });
	});

	it('skips identical titles at the same location regardless of spelling and whitespace', () => {
		const result = run([row('FLÜGELSCHLAG'), row('Flügelschlag '), row('flu\u0308gelschlag')]);
		expect(statuses(result)).toEqual(['duplicate', 'duplicate', 'duplicate']);
		for (const r of result.rows) {
			expect(r.message).toMatch(/Home/u);
			expect(r).not.toHaveProperty('gameId');
		}
		expect(gameCount()).toBe(1);
	});

	it('creates the same title at the other location and names the other location', () => {
		const result = run([row('flügelschlag', 'Cellar'), row('Flügelschlag ', 'Cellar')]);
		expect(statuses(result)).toEqual(['created_elsewhere', 'duplicate']);
		expect(result.rows[0].message).toMatch(/Home/u);
		expect(result.rows[0].gameId).toEqual(expect.any(Number));
		expect(result.rows[1].message).toMatch(/Cellar/u);
		expect(gameCount()).toBe(2);
	});

	it('judges the same title twice in one request: the second row is a duplicate', () => {
		const result = run([row('Azul'), row('azul '), row('AZUL')]);
		expect(statuses(result)).toEqual(['created', 'duplicate', 'duplicate']);
		expect(result.rows[0]).not.toHaveProperty('message');
		expect(gameCount()).toBe(2);
	});

	it('creates the same title at two locations in one request, the second row as “elsewhere”', () => {
		const result = run([row('Azul', 'Home'), row('Azul', 'Cellar'), row('Azul', 'Home')]);
		expect(statuses(result)).toEqual(['created', 'created_elsewhere', 'duplicate']);
		expect(result.rows[1].message).toMatch(/Home/u);
	});

	it('names all of several other locations', () => {
		const garage = createLocation(fx.db, fx.a, 'Garage');
		createGame(fx.db, fx.a, { title: 'Azul', locationId: cellar });
		createGame(fx.db, fx.a, { title: 'Azul', locationId: home });
		const [result] = run([row('Azul', 'Garage')]).rows;
		expect(result.status).toBe('created_elsewhere');
		expect(result.message).toMatch(/Cellar/u);
		expect(result.message).toMatch(/Home/u);
		expect(getGame(fx.db, fx.a, result.gameId as number).locationId).toBe(garage);
	});

	it('counts archived games, at every location, and says that the game is in the archive', () => {
		const archived = createGame(fx.db, fx.a, { title: 'Azul', locationId: home });
		archiveGame(fx.db, fx.a, archived.id);
		const result = run([row('azul', 'Home'), row('AZUL', 'Cellar')]);
		expect(statuses(result)).toEqual(['duplicate', 'duplicate']);
		for (const r of result.rows) expect(r.message).toMatch(/archive/u);
		expect(searchGames(fx.db, fx.a, { text: 'azul' })).toEqual([]);
	});

	it('knows no games and locations of another account', () => {
		const homeB = createLocation(fx.db, fx.b, 'Home');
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

describe('Errors in individual rows', () => {
	it('reports an unknown location and creates the valid rows', () => {
		const result = run([row('Azul'), row('Catan', 'Garage'), row('Wizard', 'Attic'), row('Pandemic')]);
		expect(statuses(result)).toEqual(['created', 'error', 'error', 'created']);
		expect(result.rows[1]).toEqual({
			index: 1,
			title: 'Catan',
			status: 'error',
			message: 'The location “Garage” doesn’t exist. Create it first.'
		});
		expect(result.rows[2].message).toBe('The location “Attic” doesn’t exist. Create it first.');
		expect(gameCount()).toBe(2);
		expect(listLocations(fx.db, fx.a)).toHaveLength(2);
	});

	it('names the missing location literally: “The location “Cellar” doesn’t exist. Create it first.”', () => {
		fx = testDb();
		createLocation(fx.db, fx.a, 'Home');
		const result = run([row('Azul', 'Cellar'), row('Catan')]);
		expect(result.rows[0].message).toBe('The location “Cellar” doesn’t exist. Create it first.');
		expect(statuses(result)).toEqual(['error', 'created']);
	});

	it('reports rows that are not an object with an empty title and carries on', () => {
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

	it('reports rows with wrong details with the message of the schema', () => {
		const result = run([
			{ location: 'Home' },
			{ title: 'Azul' },
			{ title: '', location: 'Home' },
			row('Azul', 'Home', { minPlayers: 0 }),
			row('Azul', 'Home', { locationId: home }),
			row('Azul', 'Home', { imageId: 'x' }),
			{ title: 'Azul', location: 5 },
			row('Azul', '   '),
			row('Azul', 'Home', { complexity: 'extreme' }),
			row('Azul', 'Home', { note: 'x'.repeat(2001) }),
			row('Azul', 'Home', { estimated: ['title'] }),
			row('Azul', 'Home', { bestPlayers: [0] }),
			row('Azul', 'Home', { poorPlayers: '4' }),
			row('Good')
		]);
		expect(statuses(result)).toEqual([...Array(13).fill('error'), 'created']);
		expect(result.rows[0]).toMatchObject({ title: '', message: 'Enter a title.' });
		expect(result.rows[1]).toMatchObject({ title: 'Azul', message: expect.stringMatching(/location/u) });
		expect(result.rows[3].message).toMatch(/1 to 999\./u);
		expect(result.rows[4].message).toMatch(/locationId/u);
		expect(result.rows[5].message).toMatch(/imageId/u);
		expect(result.rows[6].message).toMatch(/location/u);
		expect(result.rows[8].message).toMatch(/light, medium or heavy/u);
		expect(result.rows[9].message).toMatch(/2000/u);
		expect(result.rows[10].message).toMatch(/minPlayers/u);
		expect(result.rows[11].message).toMatch(/1 to 999\./u);
		expect(result.rows[12].message).toBe('The player counts must be a list.');
		for (const r of result.rows.slice(0, 13)) expect(r.message).toMatch(/\S/u);
		expect(gameCount()).toBe(1);
	});

	it('cuts the title of a faulty row to the limit of the title without tearing a character apart', () => {
		// The emoji consists of two units; the limit would fall exactly into its middle.
		const long = `${'a'.repeat(TITLE_MAX - 1)}😀 and even more`;
		const result = run([row(long), row(`  ${'b'.repeat(TITLE_MAX + 50)}  `), row('😀'.repeat(TITLE_MAX), 'Home', { minPlayers: 0 })]);
		expect(statuses(result)).toEqual(['error', 'error', 'error']);
		expect(result.rows[0].title).toBe('a'.repeat(TITLE_MAX - 1));
		expect(result.rows[1].title).toBe('b'.repeat(TITLE_MAX));
		expect(result.rows[2].title.isWellFormed()).toBe(true);
		expect(result.rows[2].title).toBe('😀'.repeat(TITLE_MAX / 2));
		for (const r of result.rows) expect(r.title.length).toBeLessThanOrEqual(TITLE_MAX);
	});

	it('reports contradictory ranges as row errors without leaving anything half done', () => {
		const result = run([
			row('Azul', 'Home', { minPlayers: 5, maxPlayers: 2 }),
			row('Catan', 'Home', { minMinutes: 60, maxMinutes: 30 }),
			row('Wizard')
		]);
		expect(statuses(result)).toEqual(['error', 'error', 'created']);
		expect(result.rows[0].message).toMatch(/number of players/u);
		expect(result.rows[1].message).toMatch(/playing time/u);
		expect(gameCount()).toBe(1);
	});

	it('reports contradictory lists as row errors: in both lists and outside the limits', () => {
		const result = run([
			row('Azul', 'Home', { bestPlayers: [3, 4], poorPlayers: [4] }),
			row('Catan', 'Home', { minPlayers: 2, maxPlayers: 4, bestPlayers: [5] }),
			row('Wizard', 'Home', { bestPlayers: [3], poorPlayers: [2] })
		]);
		expect(statuses(result)).toEqual(['error', 'error', 'created']);
		expect(result.rows[0].message).toMatch(/4 is in both/u);
		expect(result.rows[1].message).toMatch(/5 doesn’t fit/u);
		expect(gameCount()).toBe(1);
	});

	it('does not report a faulty row as a duplicate of the title, which may still be created afterwards', () => {
		const result = run([row('Azul', 'Garage'), row('Azul')]);
		expect(statuses(result)).toEqual(['error', 'created']);
	});
});

describe('All or nothing', () => {
	it('creates no game after a database error in the last row', () => {
		failingInsert('Last');
		createGame(fx.db, fx.a, { title: 'Existing', locationId: home });
		const rows = [row('Azul'), row('Catan', 'Cellar'), row('Last')];
		expect(() => run(rows)).toThrow('Disruption');
		expect(gameCount()).toBe(1);
		expect(searchGames(fx.db, fx.a, { text: 'azul' })).toEqual([]);
	});

	it('passes an unexpected error on instead of reporting it as a row error', () => {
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

	it('runs in the caller’s transaction and undoes everything together with it', () => {
		const outer = fx.db.transaction(() => {
			run([row('Azul')]);
			throw new Error('aborted');
		});
		expect(() => outer()).toThrow('aborted');
		expect(gameCount()).toBe(0);
	});

	it('lets an outer transaction continue after a dry run', () => {
		const outer = fx.db.transaction(() => {
			run([row('Azul')], true);
			run([row('Catan')]);
		});
		outer();
		expect(searchGames(fx.db, fx.a, {}).map((g) => g.title)).toEqual(['Catan']);
	});
});

describe('Queries', () => {
	it('queries the existing games once and not per row', () => {
		const sql: string[] = [];
		const prepare = fx.db.prepare.bind(fx.db) as (source: string) => unknown;
		vi.spyOn(fx.db, 'prepare').mockImplementation(((source: string) => {
			sql.push(source);
			return prepare(source);
		}) as never);
		const rows = Array.from({ length: 50 }, (_, i) => row(`Game ${i % 25}`, i % 2 ? 'Cellar' : 'Home'));
		const result = run(rows);
		expect(result.rows.filter((r) => r.status === 'duplicate')).toHaveLength(0);
		const scans = sql.filter((s) => /^\s*SELECT/iu.test(s) && s.includes('title_key'));
		expect(scans).toHaveLength(1);
	});
});
