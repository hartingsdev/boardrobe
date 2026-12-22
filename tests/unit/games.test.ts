import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { MOTIFS, type Game, type GameInput } from '#lib/shared/types.js';
import { openDb } from '#lib/server/db.js';
import { createPlayer, deletePlayer, listPlayers } from '#lib/server/domain/players.js';
import { createLocation, deleteLocation, listLocations } from '#lib/server/domain/locations.js';
import {
	archiveGame,
	changeGame,
	changeLocations,
	confirmEstimates,
	createGame,
	deleteGame,
	findGames,
	getGame,
	restoreGame,
	searchGames,
	setPlayedBefore,
	updateGame,
	type GameQuery
} from '#lib/server/domain/games.js';
import { ownerOf, type Owner } from '#lib/server/scope.js';
import { testDb } from '../support/db.js';
import { expectDomainError } from '../support/domain.js';

let fx: ReturnType<typeof testDb>;
let homeA: number;
let cellarA: number;
let homeB: number;
beforeEach(() => {
	fx = testDb();
	homeA = createLocation(fx.db, fx.a, 'Home');
	cellarA = createLocation(fx.db, fx.a, 'Cellar');
	homeB = createLocation(fx.db, fx.b, 'Home');
});

const make = (title: string, extra: Partial<GameInput> = {}, account = fx.a, locationId = homeA) =>
	createGame(fx.db, account, { title, locationId, ...extra });
const titles = (games: Game[]) => games.map((game) => game.title);
const addPlay = (gameId: number, account = fx.a) =>
	fx.db
		.prepare("INSERT INTO plays(account_id, game_id, played_on) VALUES (?, ?, '2026-12-01')")
		.run(account.accountId, gameId);

describe('Motif', () => {
	it('comes with search and details, also in the archive, and can be changed and emptied', () => {
		const game = make('Quacksalber', { motif: 'cauldron' });
		expect(searchGames(fx.db, fx.a, {})[0].motif).toBe('cauldron');
		expect(updateGame(fx.db, fx.a, game.id, { title: 'New' }).motif).toBe('cauldron');
		expect(updateGame(fx.db, fx.a, game.id, { motif: 'moon' }).motif).toBe('moon');
		archiveGame(fx.db, fx.a, game.id);
		expect(searchGames(fx.db, fx.a, { archived: true })[0].motif).toBe('moon');
		expect(updateGame(fx.db, fx.a, game.id, { motif: null }).motif).toBeNull();
		expect(getGame(fx.db, fx.a, game.id).motif).toBeNull();
	});

	it('names all 21 allowed values for an unknown one', () => {
		const game = make('Azul');
		for (const run of [
			() => make('X', { motif: 'dragon' as never }),
			() => updateGame(fx.db, fx.a, game.id, { motif: 'dragon' as never })
		]) {
			const error = expectDomainError(run, 'invalid', 'motif');
			for (const name of MOTIFS) expect(error.message).toContain(name);
		}
		expect(MOTIFS).toHaveLength(21);
	});

	it('the database accepts exactly the motifs the schema knows', () => {
		for (const motif of MOTIFS) expect(make(motif, { motif }).motif).toBe(motif);
	});
});

describe('Several locations', () => {
	it('keeps the first one first and finds the game at each', () => {
		const attic = createLocation(fx.db, fx.a, 'Attic');
		const game = make('Azul', { locationIds: [cellarA, homeA, cellarA] }, fx.a, cellarA);
		expect(game).toMatchObject({ locationId: cellarA, locationIds: [cellarA, homeA] });
		for (const locationId of [homeA, cellarA]) expect(titles(searchGames(fx.db, fx.a, { locationId }))).toEqual(['Azul']);
		expect(searchGames(fx.db, fx.a, { locationId: attic })).toEqual([]);
		expect(listLocations(fx.db, fx.a).map(({ gameCount }) => gameCount)).toEqual([1, 1, 0]);
		const change = (patch: Partial<GameInput>) => updateGame(fx.db, fx.a, game.id, patch).locationIds;
		expect(change({ note: 'x' })).toEqual([cellarA, homeA]);
		// The order of the list does not matter as long as the first one is still in it.
		expect(change({ locationIds: [attic, homeA, cellarA] })).toEqual([cellarA, homeA, attic]);
		expect(change({ locationIds: [attic, homeA] })).toEqual([attic, homeA]);
		expect(change({ locationId: homeA, locationIds: [attic, homeA] })).toEqual([homeA, attic]);
		// A single one replaces all.
		expect(change({ locationId: cellarA })).toEqual([cellarA]);
	});

	it('needs at least one, only own ones, and a first one from the list', () => {
		const game = make('Azul');
		expectDomainError(() => createGame(fx.db, fx.a, { title: 'New' }), 'invalid', 'locationId');
		expectDomainError(() => createGame(fx.db, fx.a, { title: 'New', locationIds: [] }), 'invalid', 'locationIds');
		for (const run of [
			() => updateGame(fx.db, fx.a, game.id, { locationIds: [homeA, homeB] }),
			() => createGame(fx.db, fx.a, { title: 'New', locationIds: [homeA, 999] })
		]) {
			expectDomainError(run, 'not_found', 'locationIds');
		}
		expectDomainError(() => updateGame(fx.db, fx.a, game.id, { locationIds: [] }), 'invalid', 'locationIds');
		expectDomainError(() => updateGame(fx.db, fx.a, game.id, { locationId: homeA, locationIds: [cellarA] }), 'invalid', 'locationId');
		expect(getGame(fx.db, fx.a, game.id).locationIds).toEqual([homeA]);
		expect(searchGames(fx.db, fx.a, {})).toHaveLength(1);
	});

	it('a location with a game cannot be deleted even if it is not the first; archived games lose only that one', () => {
		const game = make('Azul', { locationIds: [homeA, cellarA] });
		expectDomainError(() => deleteLocation(fx.db, fx.a, cellarA), 'conflict');
		archiveGame(fx.db, fx.a, game.id);
		expectDomainError(() => updateGame(fx.db, fx.a, game.id, { locationIds: [cellarA] }), 'invalid', 'locationIds');
		deleteLocation(fx.db, fx.a, homeA);
		expect(getGame(fx.db, fx.a, game.id).locationIds).toEqual([cellarA]);
		expect(restoreGame(fx.db, fx.a, game.id).locationIds).toEqual([cellarA]);
	});

	it('comes back from the archive to all its locations, or only to the given one', () => {
		const game = make('Azul', { locationIds: [homeA, cellarA] });
		archiveGame(fx.db, fx.a, game.id);
		expect(restoreGame(fx.db, fx.a, game.id).locationIds).toEqual([homeA, cellarA]);
		archiveGame(fx.db, fx.a, game.id);
		expect(restoreGame(fx.db, fx.a, game.id, cellarA).locationIds).toEqual([cellarA]);
	});
});

describe('Further details', () => {
	const NOW = new Date('2026-12-20T12:00:00Z');

	it('accepts only complete http and https links and stores them normalised', () => {
		const game = make('Azul');
		for (const field of ['bggUrl', 'rulesUrl'] as const) {
			for (const link of [
				'javascript:alert(1)',
				'JavaScript://example.org/%0Aalert(1)',
				'data:text/html,x',
				'ftp://example.org/rules.pdf',
				'example.org/rules',
				'//example.org/rules',
				'https:example.org',
				'https://',
				'',
				5
			]) {
				expectDomainError(() => updateGame(fx.db, fx.a, game.id, { [field]: link }), 'invalid', field);
				expectDomainError(() => make('New', { [field]: link }), 'invalid', field);
			}
			expect(updateGame(fx.db, fx.a, game.id, { [field]: ' HTTPS://Example.org/a b ' })[field]).toBe(
				'https://example.org/a%20b'
			);
			expect(updateGame(fx.db, fx.a, game.id, { [field]: null })[field]).toBeNull();
		}
	});

	it('derives the complexity from the number: light below 2, heavy from 3', () => {
		for (const [weight, complexity] of [
			[1, 'light'],
			[1.99, 'light'],
			[2, 'medium'],
			[2.994, 'medium'],
			[2.996, 'heavy'],
			[5, 'heavy']
		] as const) {
			expect(make('Azul', { weight }).complexity, String(weight)).toBe(complexity);
		}
		expect(titles(searchGames(fx.db, fx.a, { complexity: 'heavy' }))).toHaveLength(2);
	});

	it('keeps complexity and number in step and says so if a request names a different level', () => {
		const game = make('Azul', { complexity: 'light', estimated: ['complexity'] });
		const rated = updateGame(fx.db, fx.a, game.id, { weight: 2.271, estimated: ['weight'] });
		// The level now comes from the number, and so does the mark.
		expect(rated).toMatchObject({ weight: 2.27, complexity: 'medium', estimated: ['weight'] });
		const error = expectDomainError(
			() => updateGame(fx.db, fx.a, game.id, { complexity: 'heavy' }),
			'invalid',
			'complexity'
		);
		expect(error.message).toContain('2.27 is medium');
		expectDomainError(() => make('New', { weight: 4, complexity: 'light' }), 'invalid', 'complexity');
		expect(updateGame(fx.db, fx.a, game.id, { complexity: null }).complexity).toBe('medium');
		// Without the number the level stays and can be changed again.
		expect(updateGame(fx.db, fx.a, game.id, { weight: null })).toMatchObject({ weight: null, complexity: 'medium' });
		expect(updateGame(fx.db, fx.a, game.id, { complexity: 'heavy' }).complexity).toBe('heavy');
	});

	it('keeps the day a rating was looked up: today for a new one, unchanged for the same one', () => {
		const make_ = (extra: Partial<GameInput>) =>
			createGame(fx.db, fx.a, { title: 'Azul', locationId: homeA, ...extra }, NOW);
		const game = make_({ bggRating: 7.8 });
		expect(game.bggRatedOn).toBe('2026-12-20');
		const later = new Date('2027-03-01T12:00:00Z');
		const change = (patch: Partial<GameInput>) => updateGame(fx.db, fx.a, game.id, patch, later).bggRatedOn;
		expect(change({ note: 'x' })).toBe('2026-12-20');
		expect(change({ bggRating: 7.8 })).toBe('2026-12-20');
		expect(change({ bggRating: 7.9 })).toBe('2027-03-01');
		expect(change({ bggRatedOn: '2027-02-01' })).toBe('2027-02-01');
		expect(change({ bggRating: null })).toBeNull();
		expectDomainError(() => make_({ bggRating: 7, bggRatedOn: '2026-12-21' }), 'invalid', 'bggRatedOn');
	});

	it('rejects a day without a rating instead of dropping it, and leaves an unrated game as it is', () => {
		const day = { bggRatedOn: '2026-12-01' };
		const error = expectDomainError(() => make('New', day), 'invalid', 'bggRatedOn');
		expect(error.message).toContain('rating');
		const game = make('Azul');
		expectDomainError(() => updateGame(fx.db, fx.a, game.id, day), 'invalid', 'bggRatedOn');
		expect(updateGame(fx.db, fx.a, game.id, { bggRatedOn: null, bggRating: null }).bggRatedOn).toBeNull();
		const rated = make('Catan', { bggRating: 7, ...day });
		expectDomainError(() => updateGame(fx.db, fx.a, rated.id, { bggRating: null, ...day }), 'invalid', 'bggRatedOn');
		expect(getGame(fx.db, fx.a, rated.id)).toMatchObject({ bggRating: 7, ...day });
	});

	it('orders fixed values, drops duplicates and treats blank text as empty', () => {
		expect(
			make('Azul', {
				feel: ['tense', 'sociable'],
				description: '  ',
				edition: ' Big Box '
			})
		).toMatchObject({
			feel: ['sociable', 'tense'],
			description: null,
			edition: 'Big Box'
		});
	});

	it('marks and confirms estimated details like the others', () => {
		const game = make('Azul', {
			minAge: 8,
			categories: ['Family'],
			setupMinutes: 0,
			estimated: ['categories', 'minAge', 'feel', 'setupMinutes']
		});
		expect(game.estimated).toEqual(['categories', 'minAge', 'setupMinutes']);
		expect(updateGame(fx.db, fx.a, game.id, { minAge: 10 }).estimated).toEqual(['categories', 'setupMinutes']);
	});

	it('also takes names of those who can explain a game: known ones are matched, others created', () => {
		const anna = createPlayer(fx.db, fx.a, 'Anna');
		const game = make('Azul', { newExplainers: ['ANNA', 'Cem', 'cem'] });
		const players = () => listPlayers(fx.db, fx.a);
		const cem = players().find(({ name }) => name === 'Cem')!.id;
		expect(game.explainerIds).toEqual([anna, cem]);
		expect(players()).toHaveLength(2);
		// Together with the ids they are the whole list; nothing is created if saving fails.
		expect(updateGame(fx.db, fx.a, game.id, { explainerIds: [anna], newExplainers: ['Dana'] }).explainerIds).toHaveLength(2);
		expectDomainError(() => updateGame(fx.db, fx.a, game.id, { explainerIds: [999], newExplainers: ['Eva'] }), 'not_found', 'explainerIds');
		expectDomainError(() => make('New', { newExplainers: [' '] }), 'invalid', 'newExplainers');
		expectDomainError(
			() => make('New', { explainerIds: [anna], newExplainers: Array.from({ length: 50 }, (_, i) => `P${i}`) }),
			'invalid',
			'newExplainers'
		);
		expect(players().map(({ name }) => name)).toEqual(['Anna', 'Cem', 'Dana']);
		expect(updateGame(fx.db, fx.a, game.id, { newExplainers: [] }).explainerIds).toEqual([]);
	});

	it('knows who can explain a game, only from the own account, and forgets deleted players', () => {
		const anna = createPlayer(fx.db, fx.a, 'Anna');
		const ben = createPlayer(fx.db, fx.a, 'Ben');
		const stranger = createPlayer(fx.db, fx.b, 'Stranger');
		const game = make('Azul', { explainerIds: [ben, anna, ben] });
		expect(game.explainerIds).toEqual([anna, ben]);
		expect(updateGame(fx.db, fx.a, game.id, { note: 'x' }).explainerIds).toEqual([anna, ben]);
		for (const id of [stranger, 999]) {
			expectDomainError(
				() => updateGame(fx.db, fx.a, game.id, { note: 'y', explainerIds: [anna, id] }),
				'not_found',
				'explainerIds'
			);
			expectDomainError(() => make('New', { explainerIds: [id] }), 'not_found', 'explainerIds');
		}
		expect(getGame(fx.db, fx.a, game.id)).toMatchObject({ note: 'x', explainerIds: [anna, ben] });
		expect(titles(searchGames(fx.db, fx.a, {}))).toEqual(['Azul']);
		deletePlayer(fx.db, fx.a, ben);
		expect(getGame(fx.db, fx.a, game.id).explainerIds).toEqual([anna]);
		expect(updateGame(fx.db, fx.a, game.id, { explainerIds: [] }).explainerIds).toEqual([]);
	});
});

describe('createGame', () => {
	it('creates a game with only title and location; everything else is unknown or empty', () => {
		const game = make('Azul');
		expect(game).toEqual({
			id: expect.any(Number),
			title: 'Azul',
			locationId: homeA,
			locationIds: [homeA],
			tags: [],
			minPlayers: null,
			maxPlayers: null,
			minMinutes: null,
			maxMinutes: null,
			complexity: null,
			categories: [],
			edition: null,
			year: null,
			description: null,
			minAge: null,
			weight: null,
			bggRating: null,
			bggRatedOn: null,
			bggUrl: null,
			rulesUrl: null,
			mode: null,
			feel: [],
			setupMinutes: null,
			explainMinutes: null,
			explainerIds: [],
			expansions: [],
			estimated: [],
			note: null,
			color: null,
			motif: null,
			playedBefore: null,
			bestPlayers: [],
			poorPlayers: [],
			imageId: null,
			archivedAt: null
		});
		expect(getGame(fx.db, fx.a, game.id)).toEqual(game);
	});

	it('stores all details', () => {
		const anna = createPlayer(fx.db, fx.a, 'Anna');
		const input: GameInput = {
			title: 'Azul',
			locationId: cellarA,
			minPlayers: 2,
			maxPlayers: 4,
			minMinutes: 30,
			maxMinutes: 45,
			complexity: 'medium',
			categories: ['Tile-laying', 'Family'],
			tags: ['Portugal'],
			edition: 'Second Edition',
			year: 2020,
			description: 'Lay tiles for the king.',
			minAge: 8,
			weight: 2.27,
			bggRating: 7.75,
			bggRatedOn: '2026-12-01',
			bggUrl: 'https://example.org/game/1',
			rulesUrl: 'http://example.org/rules.pdf',
			mode: 'competitive',
			feel: ['thinky', 'relaxed'],
			setupMinutes: 0,
			explainMinutes: 10,
			explainerIds: [anna],
			note: 'With expansion',
			color: 8,
			motif: 'cauldron',
			playedBefore: true,
			bestPlayers: [3, 4],
			poorPlayers: [2],
			estimated: ['maxPlayers', 'bestPlayers', 'weight', 'mode']
		};
		const { id, imageId, archivedAt, expansions, locationIds, ...stored } = createGame(fx.db, fx.a, input) as Game;
		expect(stored).toEqual(input);
		expect(imageId).toBeNull();
		expect(expansions).toEqual([]);
		expect(locationIds).toEqual([cellarA]);
		expect(archivedAt).toBeNull();
		expect(id).toBeGreaterThan(0);
	});

	it('stores playedBefore false and null distinguishably', () => {
		expect(make('A', { playedBefore: false }).playedBefore).toBe(false);
		expect(make('B', { playedBefore: null }).playedBefore).toBeNull();
	});

	it('trims title and categories and drops duplicate categories', () => {
		const game = make('  Azul  ', { categories: [' Tile-laying ', 'tile-laying', 'Family'] });
		expect(game.title).toBe('Azul');
		expect(game.categories).toEqual(['Tile-laying', 'Family']);
	});

	it('allows two games with the same title; the import checks for duplicates', () => {
		make('Azul');
		expect(make('azul').id).not.toBe(make('Azul').id);
	});

	it.each([
		['title', '', 'title'],
		['title', 'x'.repeat(201), 'title'],
		['minPlayers', 0, 'minPlayers'],
		['maxPlayers', 1000, 'maxPlayers'],
		['minMinutes', 0, 'minMinutes'],
		['maxMinutes', 6001, 'maxMinutes'],
		['complexity', 'extreme', 'complexity'],
		['categories', ['x'.repeat(41)], 'categories'],
		['note', 'x'.repeat(2001), 'note'],
		['edition', 'x'.repeat(101), 'edition'],
		['year', 999, 'year'],
		['year', 2020.5, 'year'],
		['description', 'x'.repeat(301), 'description'],
		['minAge', 0, 'minAge'],
		['weight', 0.9, 'weight'],
		['weight', 5.1, 'weight'],
		['weight', '2', 'weight'],
		['bggRating', 11, 'bggRating'],
		['bggRatedOn', '2026-02-30', 'bggRatedOn'],
		['categories', 'Family', 'categories'],
		['categories', ['a,b'], 'categories'],
		['mode', 'solo', 'mode'],
		['feel', ['boring'], 'feel'],
		['setupMinutes', -1, 'setupMinutes'],
		['explainMinutes', 601, 'explainMinutes'],
		['explainerIds', ['Anna'], 'explainerIds'],
		['estimated', ['bggRating'], 'estimated'],
		['color', 9, 'color'],
		['motif', 'dragon', 'motif'],
		['estimated', ['motif'], 'estimated'],
		['bestPlayers', [0], 'bestPlayers'],
		['bestPlayers', 3, 'bestPlayers'],
		['poorPlayers', [1000], 'poorPlayers'],
		['poorPlayers', null, 'poorPlayers'],
		['estimated', ['title'], 'estimated'],
		['id', 5, 'id'],
		['archivedAt', 'x', 'archivedAt']
	])('rejects %s = %j with the field %s', (key, value, field) => {
		expectDomainError(() => make('Azul', { [key]: value }), 'invalid', field);
		expect(searchGames(fx.db, fx.a, {})).toEqual([]);
	});

	it('allows up to 999 players, also in the lists and in the filter, and names the limit beyond it', () => {
		const welcome = make('Welcome To', { minPlayers: 1, maxPlayers: 100, bestPlayers: [100] });
		const crowd = make('Crowd', { minPlayers: 100, maxPlayers: 999, poorPlayers: [999] });
		expect(crowd).toMatchObject({ minPlayers: 100, maxPlayers: 999, poorPlayers: [999] });
		expect(searchGames(fx.db, fx.a, { players: 100 })).toEqual([crowd, welcome]);
		expect(searchGames(fx.db, fx.a, { players: 999 })).toEqual([crowd]);
		for (const players of [0, 1000]) {
			const refused = expectDomainError(() => searchGames(fx.db, fx.a, { players }), 'invalid', 'players');
			expect(refused.message).toBe('The number of players must be a whole number from 1 to 999.');
		}
	});

	it('rejects a missing or wrong title', () => {
		expectDomainError(
			() => createGame(fx.db, fx.a, { locationId: homeA } as GameInput),
			'invalid',
			'title'
		);
		expectDomainError(() => createGame(fx.db, fx.a, null as unknown as GameInput), 'invalid');
	});

	it('rejects reversed ranges: players with the field maxPlayers, minutes with the field maxMinutes', () => {
		const players = expectDomainError(
			() => make('Azul', { minPlayers: 5, maxPlayers: 2 }),
			'invalid',
			'maxPlayers'
		);
		expect(players.message).toBe('The maximum number of players (2) can’t be below the minimum (5).');
		const minutes = expectDomainError(
			() => make('Azul', { minMinutes: 90, maxMinutes: 30 }),
			'invalid',
			'maxMinutes'
		);
		expect(minutes.message).toBe('The longest playing time (30 min) can’t be below the shortest (90 min).');
		expect(searchGames(fx.db, fx.a, {})).toEqual([]);
	});

	it('accepts equal limits and ranges with only one side', () => {
		expect(make('A', { minPlayers: 3, maxPlayers: 3, minMinutes: 20, maxMinutes: 20 }).id).toBeGreaterThan(0);
		expect(make('B', { minPlayers: 5 }).maxPlayers).toBeNull();
		expect(make('C', { maxMinutes: 5 }).minMinutes).toBeNull();
	});

	it('gives not_found for a location of another account and creates nothing', () => {
		const error = expectDomainError(() => make('Azul', {}, fx.b, homeA), 'not_found', 'locationId');
		expect(error.message).toBe('This location doesn’t exist.');
		expect(searchGames(fx.db, fx.b, {})).toEqual([]);
		expect(searchGames(fx.db, fx.a, {})).toEqual([]);
	});

	it('gives not_found for an unknown location', () => {
		expectDomainError(() => make('Azul', {}, fx.a, 9999), 'not_found', 'locationId');
	});

	it('takes marks only for fields with a value and without duplication', () => {
		const game = make('Azul', {
			minPlayers: 2,
			categories: ['Family'],
			estimated: ['categories', 'minPlayers', 'maxPlayers', 'complexity', 'minPlayers']
		});
		expect(game.estimated).toEqual(['minPlayers', 'categories']);
		expect(make('Empty', { categories: [], estimated: ['categories'] }).estimated).toEqual([]);
	});

	describe('recommended player counts', () => {
		it('sorts the lists ascending and drops duplicates', () => {
			const game = make('Azul', { bestPlayers: [4, 3, 4], poorPlayers: [10, 2, 10] });
			expect(game).toMatchObject({ bestPlayers: [3, 4], poorPlayers: [2, 10] });
			expect(getGame(fx.db, fx.a, game.id)).toMatchObject({ bestPlayers: [3, 4], poorPlayers: [2, 10] });
		});

		it('leaves the lists empty if nothing is given, and also accepts them without known limits', () => {
			expect(make('A')).toMatchObject({ bestPlayers: [], poorPlayers: [] });
			expect(make('B', { bestPlayers: [7], poorPlayers: [1] })).toMatchObject({ bestPlayers: [7], poorPlayers: [1] });
		});

		it('marks both lists as estimated, but only with numbers in them', () => {
			const game = make('Azul', {
				bestPlayers: [3],
				estimated: ['poorPlayers', 'bestPlayers', 'categories']
			});
			expect(game.estimated).toEqual(['bestPlayers']);
			expect(make('Both', { bestPlayers: [3], poorPlayers: [2], estimated: ['poorPlayers', 'bestPlayers'] }).estimated).toEqual([
				'bestPlayers',
				'poorPlayers'
			]);
			expect(make('Empty', { bestPlayers: [], estimated: ['bestPlayers'] }).estimated).toEqual([]);
		});

		it('rejects a number in both lists, with the field poorPlayers, and names the number', () => {
			const error = expectDomainError(
				() => make('Azul', { bestPlayers: [3, 4], poorPlayers: [4, 5] }),
				'invalid',
				'poorPlayers'
			);
			expect(error.message).toContain('4');
			expect(error.message).not.toContain('5');
			const several = expectDomainError(
				() => make('Azul', { bestPlayers: [3, 4, 5], poorPlayers: [5, 3] }),
				'invalid',
				'poorPlayers'
			);
			expect(several.message).toContain('3 and 5 are in both');
			expect(error.message).toContain('4 is in both');
			expect(searchGames(fx.db, fx.a, {})).toEqual([]);
		});

		it('rejects numbers outside known limits, for each list with its own field', () => {
			const high = expectDomainError(
				() => make('Azul', { minPlayers: 2, maxPlayers: 4, bestPlayers: [3, 5] }),
				'invalid',
				'bestPlayers'
			);
			expect(high.message).toContain('5');
			expect(high.message).toContain('at most 4');
			const low = expectDomainError(
				() => make('Azul', { minPlayers: 2, maxPlayers: 4, poorPlayers: [1] }),
				'invalid',
				'poorPlayers'
			);
			expect(low.message).toContain('1');
			expect(low.message).toContain('at least 2');
			expect(searchGames(fx.db, fx.a, {})).toEqual([]);
		});

		it('also checks a single known limit', () => {
			expectDomainError(() => make('A', { maxPlayers: 4, bestPlayers: [5] }), 'invalid', 'bestPlayers');
			expectDomainError(() => make('B', { minPlayers: 3, poorPlayers: [2] }), 'invalid', 'poorPlayers');
			expect(make('C', { maxPlayers: 4, bestPlayers: [4] }).bestPlayers).toEqual([4]);
			expect(make('D', { minPlayers: 3, poorPlayers: [3, 9] }).poorPlayers).toEqual([3, 9]);
		});

		it('accepts the limits themselves', () => {
			expect(make('Azul', { minPlayers: 2, maxPlayers: 4, bestPlayers: [2, 4], poorPlayers: [3] })).toMatchObject({
				bestPlayers: [2, 4],
				poorPlayers: [3]
			});
		});

		it('reports a reversed range first, then the lists', () => {
			expectDomainError(
				() => make('Azul', { minPlayers: 5, maxPlayers: 2, bestPlayers: [9] }),
				'invalid',
				'maxPlayers'
			);
		});

		it('knows the lists also on the import path through createGame, without a filter in the search', () => {
			const game = make('Azul', { minPlayers: 2, maxPlayers: 5, bestPlayers: [4], poorPlayers: [2] });
			expect(searchGames(fx.db, fx.a, {})).toEqual([game]);
			expect(searchGames(fx.db, fx.a, { players: 3 })).toEqual([game]);
			expect(() => searchGames(fx.db, fx.a, { bestPlayers: 4 } as never)).toThrow();
		});
	});
});

describe('in an outer transaction', () => {
	it('takes part in it and is rolled back with it', () => {
		const outer = fx.db.transaction(() => {
			make('Azul');
			make('Wingspan');
			throw new Error('Abort');
		});
		expect(() => outer()).toThrow('Abort');
		expect(searchGames(fx.db, fx.a, {})).toEqual([]);
	});

	it('lets the outer transaction continue if a call throws an error and it is caught', () => {
		fx.db.transaction(() => {
			make('Azul');
			expectDomainError(() => make('Other', {}, fx.a, homeB), 'not_found', 'locationId');
			make('Wingspan');
		})();
		expect(titles(searchGames(fx.db, fx.a, {}))).toEqual(['Azul', 'Wingspan']);
	});
});

describe('getGame', () => {
	it('also reads archived games', () => {
		const game = make('Azul');
		archiveGame(fx.db, fx.a, game.id);
		expect(getGame(fx.db, fx.a, game.id).archivedAt).toEqual(expect.any(String));
	});

	it('gives not_found for unknown games and those of others', () => {
		const game = make('Azul');
		const error = expectDomainError(() => getGame(fx.db, fx.b, game.id), 'not_found');
		expect(error.message).toBe('This game doesn’t exist.');
		expectDomainError(() => getGame(fx.db, fx.a, 9999), 'not_found');
		expectDomainError(() => getGame(fx.db, fx.a, 1.5), 'not_found');
	});
});

describe('searchGames', () => {
	it('without a filter returns all games of the account that are not archived, sorting umlauts with their base letter', () => {
		make('Zug um Zug');
		make('Azul');
		make('Ärgere dich nicht');
		make('apfel', {}, fx.a, cellarA);
		make('Other', {}, fx.b, homeB);
		const old = make('Archive');
		archiveGame(fx.db, fx.a, old.id);
		expect(titles(searchGames(fx.db, fx.a, {}))).toEqual([
			'apfel',
			'Ärgere dich nicht',
			'Azul',
			'Zug um Zug'
		]);
	});

	it('shows archived games only with archived: true', () => {
		make('Azul');
		const old = make('Archive');
		archiveGame(fx.db, fx.a, old.id);
		expect(titles(searchGames(fx.db, fx.a, { archived: true }))).toEqual(['Archive']);
		expect(titles(searchGames(fx.db, fx.a, { archived: false }))).toEqual(['Azul']);
	});

	it('finds text anywhere in the title, regardless of upper and lower case', () => {
		make('Flügelschlag');
		make('Azul');
		expect(titles(searchGames(fx.db, fx.a, { text: 'GEL' }))).toEqual(['Flügelschlag']);
		expect(titles(searchGames(fx.db, fx.a, { text: ' flügel ' }))).toEqual(['Flügelschlag']);
		expect(titles(searchGames(fx.db, fx.a, { text: 'FLU\u0308GEL' }))).toEqual(['Flügelschlag']);
		expect(titles(searchGames(fx.db, fx.a, { text: 'zul' }))).toEqual(['Azul']);
		expect(searchGames(fx.db, fx.a, { text: 'nothing' })).toEqual([]);
	});

	it('collapses whitespace in the search text and ignores an empty text', () => {
		make('Zug um Zug');
		make('Azul');
		expect(titles(searchGames(fx.db, fx.a, { text: 'zug   um' }))).toEqual(['Zug um Zug']);
		expect(searchGames(fx.db, fx.a, { text: '   ' })).toHaveLength(2);
		expect(searchGames(fx.db, fx.a, { text: '' })).toHaveLength(2);
	});

	it('takes % and _ in the search text literally', () => {
		make('100% knowledge');
		make('a_c');
		make('abc');
		make('Azul');
		expect(titles(searchGames(fx.db, fx.a, { text: '%' }))).toEqual(['100% knowledge']);
		expect(titles(searchGames(fx.db, fx.a, { text: '_' }))).toEqual(['a_c']);
		expect(titles(searchGames(fx.db, fx.a, { text: 'a_c' }))).toEqual(['a_c']);
		expect(titles(searchGames(fx.db, fx.a, { text: '\\' }))).toEqual([]);
	});

	it('finds similar titles only if none contains the text, best match first', () => {
		make('Ticket to Ride: Europe');
		make('Orléans');
		make('Wingspan: Europe');
		make('Wingspan');
		make('Wingpsan’s Nest');
		const found = (text: string) => {
			const { games, onlySimilar } = findGames(fx.db, fx.a, { text });
			return [onlySimilar, ...titles(games)];
		};
		expect(found('Wingpsan')).toEqual([false, 'Wingpsan’s Nest']);
		expect(found('Wingspaan')).toEqual([true, 'Wingspan', 'Wingspan: Europe', 'Wingpsan’s Nest']);
		expect(found('Orleans')).toEqual([true, 'Orléans']);
		expect(found('Ticket to Ride Europe')).toEqual([true, 'Ticket to Ride: Europe']);
		expect(found('ride europe ticket')).toEqual([true, 'Ticket to Ride: Europe']);
		expect(found('Terraforming')).toEqual([false]);
		expect(found('')).toEqual([false, 'Orléans', 'Ticket to Ride: Europe', 'Wingpsan’s Nest', 'Wingspan', 'Wingspan: Europe']);
		expect(titles(searchGames(fx.db, fx.a, { text: 'orleans' }))).toEqual(['Orléans']);
	});

	it('combines similar titles with the other filters, and a title they hide is not missing', () => {
		make('Catan', { minPlayers: 3, maxPlayers: 4, maxMinutes: 90 });
		make('Cartan', { minPlayers: 2, maxPlayers: 6, maxMinutes: 30, tags: ['Maths'] });
		const found = (query: GameQuery) => titles(searchGames(fx.db, fx.a, query));
		expect(found({ text: 'cattan' })).toEqual(['Cartan', 'Catan']);
		expect(found({ text: 'cattan', players: 6 })).toEqual(['Cartan']);
		expect(found({ text: 'cattan', maxMinutes: 60 })).toEqual(['Cartan']);
		expect(found({ text: 'cattan', tag: 'maths' })).toEqual(['Cartan']);
		expect(found({ text: 'cattan', locationId: cellarA })).toEqual([]);
		expect(findGames(fx.db, fx.a, { text: 'catan', players: 6 })).toEqual({ games: [], onlySimilar: false });
		expect(findGames(fx.db, fx.a, { text: 'cattan', players: 9 })).toEqual({ games: [], onlySimilar: false });
	});

	it('compares only with titles of the same account, and the archive apart from the shelf', () => {
		make('Wingspan', {}, fx.b, homeB);
		expect(findGames(fx.db, fx.a, { text: 'wingpsan' })).toEqual({ games: [], onlySimilar: false });
		// An exact title of somebody else, or in the archive, does not stand in the way either.
		make('Wingspam');
		expect(findGames(fx.db, fx.a, { text: 'wingspan' })).toMatchObject({ games: [{ title: 'Wingspam' }], onlySimilar: true });
		archiveGame(fx.db, fx.a, make('Wingspan').id);
		expect(findGames(fx.db, fx.a, { text: 'wingspan' })).toMatchObject({ games: [{ title: 'Wingspam' }], onlySimilar: true });
		expect(findGames(fx.db, fx.a, { text: 'wingpsan', archived: true })).toMatchObject({ games: [{ title: 'Wingspan' }], onlySimilar: true });
	});

	it('filters by location', () => {
		make('Azul');
		make('Cellar game', {}, fx.a, cellarA);
		expect(titles(searchGames(fx.db, fx.a, { locationId: cellarA }))).toEqual(['Cellar game']);
		expect(titles(searchGames(fx.db, fx.a, { locationId: homeA }))).toEqual(['Azul']);
	});

	it('gives not_found for a location in the filter that is unknown or belongs to someone else', () => {
		make('Azul');
		expectDomainError(() => searchGames(fx.db, fx.b, { locationId: homeA }), 'not_found', 'locationId');
		expectDomainError(() => searchGames(fx.db, fx.a, { locationId: 9999 }), 'not_found', 'locationId');
	});

	it('with players keeps only games whose known range contains the number', () => {
		make('2 to 4', { minPlayers: 2, maxPlayers: 4 });
		make('5 to 8', { minPlayers: 5, maxPlayers: 8 });
		make('exactly 4', { minPlayers: 4, maxPlayers: 4 });
		make('unknown');
		make('only up to 3', { maxPlayers: 3 });
		make('only from 2', { minPlayers: 2 });
		make('only up to 6', { maxPlayers: 6 });
		make('only from 5', { minPlayers: 5 });
		expect(titles(searchGames(fx.db, fx.a, { players: 4 }))).toEqual(['2 to 4', 'exactly 4']);
		expect(titles(searchGames(fx.db, fx.a, { players: 2 }))).toEqual(['2 to 4']);
		expect(titles(searchGames(fx.db, fx.a, { players: 8 }))).toEqual(['5 to 8']);
		expect(searchGames(fx.db, fx.a, { players: 1 })).toEqual([]);
	});

	it('with players leaves out a game with only one known limit, even if that limit does not exclude the number', () => {
		make('only from 2', { minPlayers: 2 });
		make('only up to 6', { maxPlayers: 6 });
		expect(searchGames(fx.db, fx.a, { players: 4 })).toEqual([]);
		expect(searchGames(fx.db, fx.a, { players: 1 })).toEqual([]);
		expect(searchGames(fx.db, fx.a, { players: 7 })).toEqual([]);
	});

	it('compares maxMinutes with the longest playing time, otherwise the shortest, and leaves out unknown ones', () => {
		make('30 to 60', { minMinutes: 30, maxMinutes: 60 });
		make('only 20', { minMinutes: 20 });
		make('only 90', { maxMinutes: 90 });
		make('unknown');
		expect(titles(searchGames(fx.db, fx.a, { maxMinutes: 60 }))).toEqual(['30 to 60', 'only 20']);
		expect(titles(searchGames(fx.db, fx.a, { maxMinutes: 59 }))).toEqual(['only 20']);
		expect(titles(searchGames(fx.db, fx.a, { maxMinutes: 90 }))).toEqual([
			'30 to 60',
			'only 20',
			'only 90'
		]);
	});

	it('filters by complexity and category (whole, regardless of upper and lower case)', () => {
		make('Light', { complexity: 'light', categories: ['Family', 'Tile-laying'] });
		make('Heavy', { complexity: 'heavy', categories: ['Strategy'] });
		make('Without');
		expect(titles(searchGames(fx.db, fx.a, { complexity: 'heavy' }))).toEqual(['Heavy']);
		expect(titles(searchGames(fx.db, fx.a, { category: 'tile-laying' }))).toEqual(['Light']);
		expect(titles(searchGames(fx.db, fx.a, { category: ' STRATEGY ' }))).toEqual(['Heavy']);
		expect(searchGames(fx.db, fx.a, { category: 'Tile' })).toEqual([]);
	});

	it('finds nothing for a text, category or tag that is longer than any can be', () => {
		make('Azul', { categories: ['Tile-laying'], tags: ['Solo'] });
		const long = `${'x'.repeat(4_001)}`;
		const normalize = vi.spyOn(String.prototype, 'normalize');
		for (const field of ['text', 'category', 'tag']) expect(searchGames(fx.db, fx.a, { [field]: long }), field).toEqual([]);
		// Measured before it is normalised.
		const longest = Math.max(0, ...normalize.mock.contexts.map((text) => String(text).length));
		normalize.mockRestore();
		expect(longest).toBeLessThanOrEqual(4_000);
		expect(titles(searchGames(fx.db, fx.a, { category: `${' '.repeat(5_000)}tile-laying` }))).toEqual(['Azul']);
		expect(titles(searchGames(fx.db, fx.a, { category: '  ', tag: '' }))).toEqual(['Azul']);
	});

	it('combines filters', () => {
		make('Fits', { minPlayers: 2, maxPlayers: 4, maxMinutes: 30, complexity: 'light', categories: ['x'] });
		make('Too long', { minPlayers: 2, maxPlayers: 4, maxMinutes: 90, complexity: 'light', categories: ['x'] });
		make('Too heavy', { minPlayers: 2, maxPlayers: 4, maxMinutes: 30, complexity: 'heavy', categories: ['x'] });
		expect(
			titles(
				searchGames(fx.db, fx.a, {
					text: 'fit',
					locationId: homeA,
					players: 3,
					maxMinutes: 45,
					complexity: 'light',
					category: 'x',
					archived: false
				})
			)
		).toEqual(['Fits']);
	});

	it('rejects invalid filters with the field', () => {
		const call = (q: object) => () => searchGames(fx.db, fx.a, q);
		expectDomainError(call({ players: 0 }), 'invalid', 'players');
		expectDomainError(call({ players: 2.5 }), 'invalid', 'players');
		expectDomainError(call({ maxMinutes: 0 }), 'invalid', 'maxMinutes');
		expectDomainError(call({ complexity: 'extreme' }), 'invalid', 'complexity');
		expectDomainError(call({ archived: 'yes' }), 'invalid', 'archived');
		expectDomainError(call({ text: 5 }), 'invalid', 'text');
		expectDomainError(call({ nope: 1 }), 'invalid');
	});

	it('orders equal titles stably by id', () => {
		const first = make('Azul');
		const second = make('Azul');
		expect(searchGames(fx.db, fx.a, {}).map((game) => game.id)).toEqual([first.id, second.id]);
	});
});

describe('updateGame', () => {
	it('changes only the given fields', () => {
		const game = make('Azul', { minPlayers: 2, maxPlayers: 4, note: 'old', categories: ['a'] });
		const updated = updateGame(fx.db, fx.a, game.id, { note: 'new', complexity: 'light' });
		expect(updated).toEqual({ ...game, note: 'new', complexity: 'light' });
		expect(getGame(fx.db, fx.a, game.id)).toEqual(updated);
	});

	it('trims the title and then finds the game under its new title', () => {
		const game = make('Azul');
		updateGame(fx.db, fx.a, game.id, { title: '  Flügelschlag ' });
		expect(titles(searchGames(fx.db, fx.a, { text: 'FLÜGEL' }))).toEqual(['Flügelschlag']);
		expect(searchGames(fx.db, fx.a, { text: 'azul' })).toEqual([]);
	});

	it('lets details be set to null and leaves everything in place with an empty patch', () => {
		const game = make('Azul', { maxPlayers: 4, note: 'x', color: 2, playedBefore: true });
		const cleared = updateGame(fx.db, fx.a, game.id, {
			maxPlayers: null,
			note: null,
			color: null,
			playedBefore: null
		});
		expect(cleared).toEqual({ ...game, maxPlayers: null, note: null, color: null, playedBefore: null });
		expect(updateGame(fx.db, fx.a, game.id, {})).toEqual(cleared);
	});

	it('moves the game if the new location belongs to the account', () => {
		const game = make('Azul');
		expect(updateGame(fx.db, fx.a, game.id, { locationId: cellarA }).locationId).toBe(cellarA);
		expect(listLocations(fx.db, fx.a).map((row) => row.gameCount)).toEqual([0, 1]);
	});

	it('gives not_found for locations of others and then changes nothing', () => {
		const game = make('Azul');
		expectDomainError(
			() => updateGame(fx.db, fx.a, game.id, { locationId: homeB, note: 'x' }),
			'not_found',
			'locationId'
		);
		expect(getGame(fx.db, fx.a, game.id)).toEqual(game);
	});

	it('gives not_found for unknown games and those of others, even with an invalid patch', () => {
		const game = make('Azul');
		expectDomainError(() => updateGame(fx.db, fx.b, game.id, { note: 'x' }), 'not_found');
		expectDomainError(() => updateGame(fx.db, fx.b, game.id, { title: '' }), 'not_found');
		expectDomainError(() => updateGame(fx.db, fx.a, 9999, {}), 'not_found');
		expect(getGame(fx.db, fx.a, game.id)).toEqual(game);
	});

	it('rejects invalid patches and changes nothing', () => {
		const game = make('Azul');
		expectDomainError(() => updateGame(fx.db, fx.a, game.id, { title: ' ' }), 'invalid', 'title');
		expectDomainError(() => updateGame(fx.db, fx.a, game.id, { minPlayers: 0 }), 'invalid', 'minPlayers');
		expectDomainError(() => updateGame(fx.db, fx.a, game.id, { locationId: null } as never), 'invalid', 'locationId');
		expectDomainError(() => updateGame(fx.db, fx.a, game.id, { id: 5 } as never), 'invalid', 'id');
		expectDomainError(() => updateGame(fx.db, fx.a, game.id, { imageId: 'x' } as never), 'invalid', 'imageId');
		expect(getGame(fx.db, fx.a, game.id)).toEqual(game);
	});

	it('checks the range against stored values if a patch changes only one side', () => {
		const game = make('Azul', { minPlayers: 2, maxPlayers: 4, minMinutes: 30, maxMinutes: 60 });
		expectDomainError(() => updateGame(fx.db, fx.a, game.id, { minPlayers: 5 }), 'invalid', 'maxPlayers');
		expectDomainError(() => updateGame(fx.db, fx.a, game.id, { maxPlayers: 1 }), 'invalid', 'maxPlayers');
		expectDomainError(() => updateGame(fx.db, fx.a, game.id, { minMinutes: 90 }), 'invalid', 'maxMinutes');
		expectDomainError(() => updateGame(fx.db, fx.a, game.id, { maxMinutes: 10 }), 'invalid', 'maxMinutes');
		expectDomainError(
			() => updateGame(fx.db, fx.a, game.id, { minPlayers: 5, maxPlayers: 2 }),
			'invalid',
			'maxPlayers'
		);
		expect(getGame(fx.db, fx.a, game.id)).toEqual(game);
		expect(updateGame(fx.db, fx.a, game.id, { minPlayers: 4 }).minPlayers).toBe(4);
		expect(updateGame(fx.db, fx.a, game.id, { minPlayers: 1, maxPlayers: 9 })).toMatchObject({
			minPlayers: 1,
			maxPlayers: 9
		});
	});

	it('lets a game with a one-sided range be completed with the other side if it fits', () => {
		const game = make('Azul', { minPlayers: 3 });
		expectDomainError(() => updateGame(fx.db, fx.a, game.id, { maxPlayers: 2 }), 'invalid', 'maxPlayers');
		expect(updateGame(fx.db, fx.a, game.id, { maxPlayers: 3 }).maxPlayers).toBe(3);
	});

	describe('recommended player counts', () => {
		const withLists = () =>
			make('Azul', { minPlayers: 2, maxPlayers: 6, bestPlayers: [3, 5], poorPlayers: [2] });

		it('changes one list, sorts it and leaves the other in place', () => {
			const game = withLists();
			expect(updateGame(fx.db, fx.a, game.id, { bestPlayers: [4, 3, 4] })).toEqual({
				...game,
				bestPlayers: [3, 4]
			});
			expect(updateGame(fx.db, fx.a, game.id, { poorPlayers: [] }).poorPlayers).toEqual([]);
		});

		it('lets the lists be swapped and emptied', () => {
			const game = make('Azul', { bestPlayers: [3], poorPlayers: [4] });
			expect(updateGame(fx.db, fx.a, game.id, { bestPlayers: [4], poorPlayers: [3] })).toMatchObject({
				bestPlayers: [4],
				poorPlayers: [3]
			});
			expect(updateGame(fx.db, fx.a, game.id, { bestPlayers: [], poorPlayers: [] })).toMatchObject({
				bestPlayers: [],
				poorPlayers: []
			});
		});

		it('rejects a number that is already in the other list, with the field that is being changed', () => {
			const game = withLists();
			const poor = expectDomainError(
				() => updateGame(fx.db, fx.a, game.id, { poorPlayers: [2, 3] }),
				'invalid',
				'poorPlayers'
			);
			expect(poor.message).toContain('3');
			const best = expectDomainError(
				() => updateGame(fx.db, fx.a, game.id, { bestPlayers: [2, 3] }),
				'invalid',
				'bestPlayers'
			);
			expect(best.message).toContain('2');
			expectDomainError(
				() => updateGame(fx.db, fx.a, game.id, { bestPlayers: [4], poorPlayers: [4] }),
				'invalid',
				'poorPlayers'
			);
			expect(getGame(fx.db, fx.a, game.id)).toEqual(game);
		});

		it('rejects a list that violates the known limits, even if only the list is changed', () => {
			const game = withLists();
			const high = expectDomainError(
				() => updateGame(fx.db, fx.a, game.id, { bestPlayers: [3, 7] }),
				'invalid',
				'bestPlayers'
			);
			expect(high.message).toContain('7');
			expect(high.message).toContain('at most 6');
			const low = expectDomainError(
				() => updateGame(fx.db, fx.a, game.id, { poorPlayers: [1] }),
				'invalid',
				'poorPlayers'
			);
			expect(low.message).toContain('1');
			expect(low.message).toContain('at least 2');
			expect(getGame(fx.db, fx.a, game.id)).toEqual(game);
		});

		it('rejects limits that no longer include a stored number, with the field of the limit', () => {
			const game = withLists();
			const max = expectDomainError(
				() => updateGame(fx.db, fx.a, game.id, { maxPlayers: 4 }),
				'invalid',
				'maxPlayers'
			);
			expect(max.message).toContain('5');
			expect(max.message).toContain('Best with');
			expect(max.message).not.toContain('3');
			const min = expectDomainError(
				() => updateGame(fx.db, fx.a, game.id, { minPlayers: 4 }),
				'invalid',
				'minPlayers'
			);
			expect(min.message).toContain('3');
			expect(min.message).toContain('Best with');
			expectDomainError(() => updateGame(fx.db, fx.a, game.id, { minPlayers: 3, maxPlayers: 4 }), 'invalid', 'maxPlayers');
			expect(getGame(fx.db, fx.a, game.id)).toEqual(game);
		});

		it('names the list when list and limit are in the same patch', () => {
			const game = withLists();
			expectDomainError(
				() => updateGame(fx.db, fx.a, game.id, { maxPlayers: 4, bestPlayers: [5] }),
				'invalid',
				'bestPlayers'
			);
		});

		it('lets limits and lists be changed together if they fit together afterwards', () => {
			const game = withLists();
			expect(
				updateGame(fx.db, fx.a, game.id, { minPlayers: 3, maxPlayers: 4, bestPlayers: [3, 4], poorPlayers: [] })
			).toMatchObject({ minPlayers: 3, maxPlayers: 4, bestPlayers: [3, 4], poorPlayers: [] });
		});

		it('lets a limit be emptied that would exclude a number', () => {
			const game = withLists();
			expect(updateGame(fx.db, fx.a, game.id, { maxPlayers: null }).maxPlayers).toBeNull();
			expect(updateGame(fx.db, fx.a, game.id, { maxPlayers: 8, minPlayers: null }).bestPlayers).toEqual([3, 5]);
		});

		it('checks only if a patch touches limits or lists', () => {
			const game = withLists();
			expect(updateGame(fx.db, fx.a, game.id, { title: 'Azul Duell', note: 'x', maxMinutes: 30 })).toMatchObject({
				bestPlayers: [3, 5],
				poorPlayers: [2]
			});
		});

		it('sets no limit when patching a game without limits', () => {
			const game = make('Azul');
			expect(updateGame(fx.db, fx.a, game.id, { bestPlayers: [12], poorPlayers: [1] })).toMatchObject({
				bestPlayers: [12],
				poorPlayers: [1]
			});
		});

		it('rejects invalid lists', () => {
			const game = withLists();
			expectDomainError(() => updateGame(fx.db, fx.a, game.id, { bestPlayers: [0] }), 'invalid', 'bestPlayers');
			expectDomainError(() => updateGame(fx.db, fx.a, game.id, { poorPlayers: null } as never), 'invalid', 'poorPlayers');
			expect(getGame(fx.db, fx.a, game.id)).toEqual(game);
		});
	});

	describe('The mark “estimated”', () => {
		const estimatedGame = () =>
			make('Azul', {
				minPlayers: 2,
				maxPlayers: 3,
				complexity: 'medium',
				categories: ['Family'],
				estimated: ['minPlayers', 'maxPlayers', 'complexity', 'categories']
			});

		it('takes a changed field out of estimated; other marks stay', () => {
			const game = estimatedGame();
			const updated = updateGame(fx.db, fx.a, game.id, { maxPlayers: 4 });
			expect(updated.maxPlayers).toBe(4);
			expect(updated.estimated).toEqual(['minPlayers', 'complexity', 'categories']);
		});

		it('keeps the mark if the patch names the field in estimated; the rest stay', () => {
			const game = estimatedGame();
			expect(
				updateGame(fx.db, fx.a, game.id, { maxPlayers: 4, estimated: ['maxPlayers'] }).estimated
			).toEqual(['minPlayers', 'maxPlayers', 'complexity', 'categories']);
		});

		it('with estimated deals only with changed fields: unnamed ones lose their mark, other marks stay', () => {
			const game = estimatedGame();
			const updated = updateGame(fx.db, fx.a, game.id, {
				maxPlayers: 4,
				complexity: 'heavy',
				estimated: ['complexity']
			});
			expect(updated.estimated).toEqual(['minPlayers', 'complexity', 'categories']);
			const other = estimatedGame();
			expect(updateGame(fx.db, fx.a, other.id, { minPlayers: 1, estimated: [] }).estimated).toEqual([
				'maxPlayers',
				'complexity',
				'categories'
			]);
		});

		it('marks a changed field that was not marked before if the patch names it in estimated', () => {
			const game = make('Azul', { minPlayers: 2, maxPlayers: 4, estimated: ['maxPlayers'] });
			const updated = updateGame(fx.db, fx.a, game.id, { minPlayers: 3, estimated: ['minPlayers'] });
			expect(updated.estimated).toEqual(['minPlayers', 'maxPlayers']);
		});

		it('marks nothing if estimated names a field that the patch does not change', () => {
			const game = make('Azul', { minPlayers: 2, maxPlayers: 4, complexity: 'light', estimated: ['minPlayers'] });
			const updated = updateGame(fx.db, fx.a, game.id, {
				maxPlayers: 5,
				estimated: ['complexity', 'maxPlayers']
			});
			expect(updated.estimated).toEqual(['minPlayers', 'maxPlayers']);
			const other = updateGame(fx.db, fx.a, game.id, { maxPlayers: 6, estimated: ['complexity'] });
			expect(other.estimated).toEqual(['minPlayers']);
		});

		it('for a patch without a markable field, estimated replaces the whole list, so that “Looks right” removes marks', () => {
			const game = estimatedGame();
			const updated = updateGame(fx.db, fx.a, game.id, { estimated: ['minPlayers', 'categories'] });
			expect(updated.estimated).toEqual(['minPlayers', 'categories']);
			expect(updated).toEqual({ ...game, estimated: ['minPlayers', 'categories'] });
			expect(updateGame(fx.db, fx.a, game.id, { estimated: [] }).estimated).toEqual([]);
			expect(updateGame(fx.db, fx.a, game.id, { note: 'x', estimated: ['complexity'] }).estimated).toEqual([
				'complexity'
			]);
		});

		it('leaves marks in place for patches without markable fields and without estimated', () => {
			const game = estimatedGame();
			expect(updateGame(fx.db, fx.a, game.id, { note: 'x', title: 'New', color: 3 }).estimated).toEqual(
				game.estimated
			);
		});

		it('takes out every changed markable field, including categories and complexity', () => {
			const game = estimatedGame();
			const updated = updateGame(fx.db, fx.a, game.id, { complexity: 'heavy', categories: ['New'] });
			expect(updated.estimated).toEqual(['minPlayers', 'maxPlayers']);
		});

		it('takes a field out even if the patch writes the same value', () => {
			const game = estimatedGame();
			expect(updateGame(fx.db, fx.a, game.id, { maxPlayers: 3 }).estimated).not.toContain('maxPlayers');
		});

		it('can mark a field anew with a patch of estimated alone', () => {
			const game = make('Azul', { maxPlayers: 4 });
			expect(updateGame(fx.db, fx.a, game.id, { estimated: ['maxPlayers'] }).estimated).toEqual([
				'maxPlayers'
			]);
		});

		it('throws away marks for fields without a value', () => {
			const game = estimatedGame();
			const cleared = updateGame(fx.db, fx.a, game.id, {
				maxPlayers: null,
				estimated: ['maxPlayers']
			});
			expect(cleared.estimated).toEqual(['minPlayers', 'complexity', 'categories']);
			const tagless = updateGame(fx.db, fx.a, estimatedGame().id, { categories: [], estimated: ['categories'] });
			expect(tagless.estimated).toEqual(['minPlayers', 'maxPlayers', 'complexity']);
			expect(
				updateGame(fx.db, fx.a, estimatedGame().id, { estimated: ['minMinutes', 'complexity'] }).estimated
			).toEqual(['complexity']);
		});

		it('always orders estimated the same way, without duplication', () => {
			const game = make('Azul', { minPlayers: 2, categories: ['a'], complexity: 'light' });
			expect(
				updateGame(fx.db, fx.a, game.id, { estimated: ['categories', 'complexity', 'minPlayers', 'categories'] }).estimated
			).toEqual(['minPlayers', 'complexity', 'categories']);
		});

		it('always orders estimated the same way, also with the lists of recommended player counts', () => {
			const game = make('Azul', { minPlayers: 2, categories: ['a'], bestPlayers: [3], poorPlayers: [2] });
			expect(
				updateGame(fx.db, fx.a, game.id, {
					estimated: ['categories', 'poorPlayers', 'minPlayers', 'bestPlayers', 'poorPlayers']
				}).estimated
			).toEqual(['minPlayers', 'bestPlayers', 'poorPlayers', 'categories']);
		});

		describe('for the lists of recommended player counts', () => {
			const listed = () =>
				make('Azul', {
					minPlayers: 2,
					maxPlayers: 6,
					bestPlayers: [3, 4],
					poorPlayers: [2],
					estimated: ['minPlayers', 'bestPlayers', 'poorPlayers']
				});

			it('takes a changed list out of estimated, the other marks stay', () => {
				const game = listed();
				expect(updateGame(fx.db, fx.a, game.id, { bestPlayers: [4] }).estimated).toEqual([
					'minPlayers',
					'poorPlayers'
				]);
				expect(updateGame(fx.db, fx.a, listed().id, { poorPlayers: [] }).estimated).toEqual([
					'minPlayers',
					'bestPlayers'
				]);
			});

			it('keeps the mark if the patch names the list in estimated', () => {
				const game = listed();
				expect(
					updateGame(fx.db, fx.a, game.id, { bestPlayers: [4], estimated: ['bestPlayers'] }).estimated
				).toEqual(['minPlayers', 'bestPlayers', 'poorPlayers']);
			});

			it('leaves the marks of the lists in place if only a limit is changed', () => {
				const game = listed();
				expect(updateGame(fx.db, fx.a, game.id, { maxPlayers: 8 }).estimated).toEqual([
					'minPlayers',
					'bestPlayers',
					'poorPlayers'
				]);
			});

			it('with “Looks right” (estimated without any other change) takes out both lists at once', () => {
				const game = listed();
				expect(updateGame(fx.db, fx.a, game.id, { estimated: ['minPlayers'] }).estimated).toEqual(['minPlayers']);
				expect(updateGame(fx.db, fx.a, game.id, { estimated: [] })).toEqual({ ...game, estimated: [] });
			});

			it('throws away the mark of an emptied list', () => {
				const game = listed();
				expect(
					updateGame(fx.db, fx.a, game.id, { bestPlayers: [], estimated: ['bestPlayers'] }).estimated
				).toEqual(['minPlayers', 'poorPlayers']);
			});
		});
	});

	it('changes details of archived games, but not their location', () => {
		const game = make('Azul');
		archiveGame(fx.db, fx.a, game.id);
		expect(updateGame(fx.db, fx.a, game.id, { note: 'x' }).note).toBe('x');
		const error = expectDomainError(
			() => updateGame(fx.db, fx.a, game.id, { locationId: cellarA }),
			'invalid',
			'locationId'
		);
		expect(error.message).toBe('An archived game can’t be moved. Restore it first.');
		// The location stays where it was when the game was archived.
		expect(getGame(fx.db, fx.a, game.id).locationId).toBe(homeA);
	});
});

describe('setPlayedBefore', () => {
	it('sets the value for all given games and returns how many', () => {
		const one = make('A');
		const two = make('B');
		const three = make('C');
		expect(setPlayedBefore(fx.db, fx.a, [one.id, two.id], false)).toBe(2);
		expect(getGame(fx.db, fx.a, one.id).playedBefore).toBe(false);
		expect(getGame(fx.db, fx.a, two.id).playedBefore).toBe(false);
		expect(getGame(fx.db, fx.a, three.id).playedBefore).toBeNull();
		expect(setPlayedBefore(fx.db, fx.a, [one.id], true)).toBe(1);
		expect(getGame(fx.db, fx.a, one.id).playedBefore).toBe(true);
		expect(setPlayedBefore(fx.db, fx.a, [one.id, two.id], null)).toBe(2);
		expect(getGame(fx.db, fx.a, two.id).playedBefore).toBeNull();
	});

	it('counts games given twice once and returns 0 for no game', () => {
		const one = make('A');
		expect(setPlayedBefore(fx.db, fx.a, [one.id, one.id], true)).toBe(1);
		expect(setPlayedBefore(fx.db, fx.a, [], true)).toBe(0);
	});

	it('gives not_found for someone else’s id and changes no game', () => {
		const mine = make('A');
		const theirs = make('B', { playedBefore: null }, fx.b, homeB);
		expectDomainError(() => setPlayedBefore(fx.db, fx.a, [mine.id, theirs.id], true), 'not_found');
		expect(getGame(fx.db, fx.a, mine.id).playedBefore).toBeNull();
		expect(getGame(fx.db, fx.b, theirs.id).playedBefore).toBeNull();
		expectDomainError(() => setPlayedBefore(fx.db, fx.a, [mine.id, 9999], true), 'not_found');
		expect(getGame(fx.db, fx.a, mine.id).playedBefore).toBeNull();
	});

	it('takes up to 200 games and rejects more', () => {
		const ids = Array.from({ length: 201 }, (_, i) => make(`Game ${i}`).id);
		expect(setPlayedBefore(fx.db, fx.a, ids.slice(0, 200), true)).toBe(200);
		expectDomainError(() => setPlayedBefore(fx.db, fx.a, ids, false), 'invalid', 'ids');
		expect(getGame(fx.db, fx.a, ids[0]).playedBefore).toBe(true);
	});

	it('rejects invalid input', () => {
		const game = make('A');
		expectDomainError(() => setPlayedBefore(fx.db, fx.a, [game.id], 'yes' as never), 'invalid', 'value');
		expectDomainError(() => setPlayedBefore(fx.db, fx.a, [game.id], undefined as never), 'invalid', 'value');
		expectDomainError(() => setPlayedBefore(fx.db, fx.a, [1.5], true), 'invalid', 'ids');
		expectDomainError(() => setPlayedBefore(fx.db, fx.a, 'x' as never, true), 'invalid', 'ids');
		// A wrong element type also gets our own message, not the one from zod.
		for (const ids of [[game.id, 'a'], [null], [{}], [game.id, 1.5], [true]]) {
			const error = expectDomainError(() => setPlayedBefore(fx.db, fx.a, ids as never, true), 'invalid', 'ids');
			expect(error.message).toBe('The games must be given as a list of ids.');
		}
		expect(getGame(fx.db, fx.a, game.id).playedBefore).toBeNull();
	});
});

describe('archiveGame and restoreGame', () => {
	it('archives: time set, location stays, game no longer on the shelf', () => {
		const game = make('Azul');
		const archived = archiveGame(fx.db, fx.a, game.id);
		expect(archived).toEqual({ ...game, locationId: homeA, archivedAt: expect.any(String) });
		expect(getGame(fx.db, fx.a, game.id).locationId).toBe(homeA);
		// In the archive the search still finds it at its location.
		expect(titles(searchGames(fx.db, fx.a, { archived: true, locationId: homeA }))).toEqual(['Azul']);
		expect(archived.archivedAt).toMatch(/^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d\.\d{3}Z$/u);
		expect(searchGames(fx.db, fx.a, {})).toEqual([]);
		expect(listLocations(fx.db, fx.a)[0].gameCount).toBe(0);
	});

	it('archives an archived game once more without effect', () => {
		const game = make('Azul');
		const first = archiveGame(fx.db, fx.a, game.id);
		expect(archiveGame(fx.db, fx.a, game.id)).toEqual(first);
	});

	it('restores with a location', () => {
		const game = make('Azul');
		archiveGame(fx.db, fx.a, game.id);
		expect(restoreGame(fx.db, fx.a, game.id, cellarA)).toEqual({ ...game, locationId: cellarA, locationIds: [cellarA] });
		expect(titles(searchGames(fx.db, fx.a, {}))).toEqual(['Azul']);
	});

	it('restores at the old location if none is given', () => {
		const game = make('Azul');
		archiveGame(fx.db, fx.a, game.id);
		expect(restoreGame(fx.db, fx.a, game.id)).toEqual(game);
		expect(titles(searchGames(fx.db, fx.a, { locationId: homeA }))).toEqual(['Azul']);
	});

	it('demands a location for restoring if the old one was deleted', () => {
		const game = make('Azul', {}, fx.a, cellarA);
		archiveGame(fx.db, fx.a, game.id);
		deleteLocation(fx.db, fx.a, cellarA);
		expect(getGame(fx.db, fx.a, game.id).locationId).toBeNull();
		const error = expectDomainError(() => restoreGame(fx.db, fx.a, game.id), 'invalid', 'locationId');
		expect(error.message).toBe('Choose a location for the game to go back to.');
		expect(getGame(fx.db, fx.a, game.id).archivedAt).not.toBeNull();
		expect(restoreGame(fx.db, fx.a, game.id, homeA)).toEqual({ ...game, locationId: homeA, locationIds: [homeA], archivedAt: null });
	});

	it('gives not_found when restoring to locations that are unknown or belong to someone else', () => {
		const game = make('Azul');
		archiveGame(fx.db, fx.a, game.id);
		expectDomainError(() => restoreGame(fx.db, fx.a, game.id, homeB), 'not_found', 'locationId');
		expectDomainError(() => restoreGame(fx.db, fx.a, game.id, 9999), 'not_found', 'locationId');
		expect(getGame(fx.db, fx.a, game.id).archivedAt).not.toBeNull();
	});

	it('restores a game that is not archived without effect and does not move it', () => {
		const game = make('Azul');
		expect(restoreGame(fx.db, fx.a, game.id)).toEqual(game);
		expect(restoreGame(fx.db, fx.a, game.id, cellarA)).toEqual(game);
		expect(getGame(fx.db, fx.a, game.id).locationId).toBe(homeA);
	});

	it('checks the location even when restoring has no effect', () => {
		const game = make('Azul');
		expectDomainError(() => restoreGame(fx.db, fx.a, game.id, homeB), 'not_found', 'locationId');
	});

	it('keeps plays and details when archiving and restoring', () => {
		const game = make('Azul', { minPlayers: 2, categories: ['x'], estimated: ['minPlayers'] });
		addPlay(game.id);
		archiveGame(fx.db, fx.a, game.id);
		expect(restoreGame(fx.db, fx.a, game.id, homeA)).toEqual(game);
		expect(fx.db.prepare('SELECT COUNT(*) AS n FROM plays').get()).toEqual({ n: 1 });
	});
});

// There are no pictures here; images.test.ts checks their files.
const noImages = { dataDir: '/does/not/exist' };

describe('deleteGame', () => {
	it('deletes a game without plays', () => {
		const game = make('Azul');
		make('Other');
		deleteGame(fx.db, noImages, fx.a, game.id);
		expectDomainError(() => getGame(fx.db, fx.a, game.id), 'not_found');
		expect(titles(searchGames(fx.db, fx.a, {}))).toEqual(['Other']);
	});

	it('also deletes an archived game without plays', () => {
		const game = make('Azul');
		archiveGame(fx.db, fx.a, game.id);
		deleteGame(fx.db, noImages, fx.a, game.id);
		expectDomainError(() => getGame(fx.db, fx.a, game.id), 'not_found');
	});

	it('gives conflict for a game with a play and leaves it in place', () => {
		const game = make('Azul');
		addPlay(game.id);
		const error = expectDomainError(() => deleteGame(fx.db, noImages, fx.a, game.id), 'conflict');
		expect(error.message).toBe('This game has plays. Archive it instead.');
		expect(getGame(fx.db, fx.a, game.id)).toEqual(game);
	});
});

describe('changes that start from what is stored', () => {
	it('two locations added one after the other from the same view both stay', () => {
		const attic = createLocation(fx.db, fx.a, 'Attic');
		const game = make('Azul');
		changeLocations(fx.db, fx.a, game.id, { add: cellarA });
		expect(changeLocations(fx.db, fx.a, game.id, { add: attic }).locationIds).toEqual([homeA, cellarA, attic]);
		// Meanwhile somebody takes one away; adding one that is there already changes nothing.
		expect(changeLocations(fx.db, fx.a, game.id, { remove: homeA }).locationIds).toEqual([cellarA, attic]);
		expect(changeLocations(fx.db, fx.a, game.id, { add: attic }).locationIds).toEqual([cellarA, attic]);
		expect(changeLocations(fx.db, fx.a, game.id, { add: homeA, remove: attic }).locationIds).toEqual([cellarA, homeA]);
	});

	it('the last location cannot be taken away, a wrong one not be added, and an archived game not be moved', () => {
		const game = make('Azul');
		expectDomainError(() => changeLocations(fx.db, fx.a, game.id, { remove: homeA }), 'invalid', 'locationIds');
		expectDomainError(() => changeLocations(fx.db, fx.a, game.id, { add: homeB }), 'not_found', 'locationIds');
		expectDomainError(() => changeLocations(fx.db, fx.a, game.id, { add: NaN }), 'invalid', 'locationIds');
		archiveGame(fx.db, fx.a, game.id);
		expectDomainError(() => changeLocations(fx.db, fx.a, game.id, { add: cellarA }), 'invalid', 'locationIds');
		expect(getGame(fx.db, fx.a, game.id).locationIds).toEqual([homeA]);
	});

	it('confirming one estimate leaves those that were confirmed or added in the meantime alone', () => {
		const game = make('Azul', { minPlayers: 2, maxPlayers: 4, estimated: ['minPlayers', 'maxPlayers'] });
		confirmEstimates(fx.db, fx.a, game.id, ['minPlayers']);
		updateGame(fx.db, fx.a, game.id, { year: 2017, estimated: ['year'] });
		expect(confirmEstimates(fx.db, fx.a, game.id, ['maxPlayers', 'nonsense']).estimated).toEqual(['year']);
		expect(confirmEstimates(fx.db, fx.a, game.id, []).estimated).toEqual(['year']);
	});

	it('nobody else can write between reading and writing', () => {
		const folder = mkdtempSync(join(tmpdir(), 'boardrobe-games-'));
		const path = join(folder, 'app.db');
		const [db, other] = [openDb(path), openDb(path)];
		try {
			other.pragma('busy_timeout = 0');
			const account = ownerOf(Number(db.prepare("INSERT INTO accounts(issuer, sub) VALUES ('https://id.test', 'x')").run().lastInsertRowid));
			const { id } = createGame(db, account, { title: 'Azul', locationId: createLocation(db, account, 'Home') });
			const write = () => updateGame(other, account, id, { note: 'other' });
			changeGame(db, account, id, () => {
				expect(write).toThrow(/locked/);
				return { year: 2017 };
			});
			write();
			expect(getGame(db, account, id)).toMatchObject({ year: 2017, note: 'other' });
		} finally {
			db.close();
			other.close();
			rmSync(folder, { recursive: true, force: true });
		}
	});
});

describe('someone else’s games', () => {
	type Call = (db: typeof fx.db, account: Owner, game: number) => unknown;
	const calls: [string, Call][] = [
		['getGame', (db, account, id) => getGame(db, account, id)],
		['updateGame', (db, account, id) => updateGame(db, account, id, { note: 'x' })],
		['changeGame', (db, account, id) => changeGame(db, account, id, () => ({ note: 'x' }))],
		['changeLocations', (db, account, id) => changeLocations(db, account, id, { add: homeB })],
		['confirmEstimates', (db, account, id) => confirmEstimates(db, account, id, ['minPlayers'])],
		['archiveGame', (db, account, id) => archiveGame(db, account, id)],
		['restoreGame', (db, account, id) => restoreGame(db, account, id, homeB)],
		['deleteGame', (db, account, id) => deleteGame(db, noImages, account, id)],
		['setPlayedBefore', (db, account, id) => setPlayedBefore(db, account, [id], true)]
	];

	it.each(calls)('give not_found for %s and change nothing', (_name, call) => {
		const mine = make('Azul', { playedBefore: null, note: 'a' });
		archiveGame(fx.db, fx.a, make('Old').id);
		const before = JSON.stringify(searchGames(fx.db, fx.a, { archived: true }).concat(searchGames(fx.db, fx.a, {})));
		expectDomainError(() => call(fx.db, fx.b, mine.id), 'not_found');
		expect(
			JSON.stringify(searchGames(fx.db, fx.a, { archived: true }).concat(searchGames(fx.db, fx.a, {})))
		).toBe(before);
	});

	it('shows the other account nothing in any search', () => {
		make('Azul');
		expect(searchGames(fx.db, fx.b, {})).toEqual([]);
		expect(searchGames(fx.db, fx.b, { text: 'azul', archived: true })).toEqual([]);
	});
});
