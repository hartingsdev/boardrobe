import { beforeEach, describe, expect, it } from 'vitest';
import type { ExpansionInput, Game } from '#lib/shared/types.js';
import { createExpansion, deleteExpansion, getExpansion, updateExpansion } from '#lib/server/domain/expansions.js';
import { archiveGame, createGame, deleteGame, getGame, searchGames } from '#lib/server/domain/games.js';
import { createLocation } from '#lib/server/domain/locations.js';
import { createPlay, getPlay, updatePlay } from '#lib/server/domain/plays.js';
import { testDb } from '../support/db.js';
import { expectDomainError } from '../support/domain.js';

const NOW = new Date('2026-12-20T12:00:00Z');

let fx: ReturnType<typeof testDb>;
let home: number;
let wonders: Game;
let catan: Game;
let foreign: Game;
beforeEach(() => {
	fx = testDb();
	home = createLocation(fx.db, fx.a, 'Home');
	wonders = createGame(fx.db, fx.a, { title: '7 Wonders', locationId: home });
	catan = createGame(fx.db, fx.a, { title: 'Catan', locationId: home });
	foreign = createGame(fx.db, fx.b, { title: 'Azul', locationId: createLocation(fx.db, fx.b, 'Home') });
});

const add = (name: string, extra: Partial<ExpansionInput> = {}, gameId = wonders.id) =>
	createExpansion(fx.db, fx.a, gameId, { name, ...extra });
const names = (id = wonders.id) => getGame(fx.db, fx.a, id).expansions.map(({ name }) => name);
const count = (table: string) => fx.db.prepare(`SELECT COUNT(*) FROM ${table}`).pluck().get();

describe('expansions of a game', () => {
	it('stores all details and shows them with the game, sorted by year and name', () => {
		const details = {
			name: 'Cities',
			year: 2021,
			rulesUrl: 'https://example.org/cities.pdf',
			minPlayers: 3,
			maxPlayers: 8,
			minMinutes: 40,
			maxMinutes: 60
		};
		const { id, gameId, ...stored } = createExpansion(fx.db, fx.a, wonders.id, details);
		expect(stored).toEqual(details);
		expect(gameId).toBe(wonders.id);
		add('Without a year');
		add('Armada', { year: 2021 });
		add('Wonder Pack', { year: 2013 });
		expect(names()).toEqual(['Wonder Pack', 'Armada', 'Cities', 'Without a year']);
		expect(getGame(fx.db, fx.a, wonders.id).expansions[2]).toEqual({ id, ...details });
		expect(names(catan.id)).toEqual([]);
		expect(searchGames(fx.db, fx.a, { text: 'wonders' })[0].expansions).toHaveLength(4);
	});

	it.each([
		['name', ' '],
		['name', 'x'.repeat(201)],
		['year', 3000],
		['rulesUrl', 'javascript:alert(1)'],
		['minPlayers', 0],
		['maxMinutes', 6001],
		['note', 'x']
	])('rejects %s = %j when adding and changing', (field, value) => {
		const { id } = add('Leaders');
		expectDomainError(() => add('New', { [field]: value }), 'invalid', field);
		expectDomainError(() => updateExpansion(fx.db, fx.a, id, { [field]: value }), 'invalid', field);
		expect(names()).toEqual(['Leaders']);
	});

	it('allows up to 999 players and names the limit beyond it', () => {
		const { id } = add('Crowd', { minPlayers: 100, maxPlayers: 999 });
		expect(getExpansion(fx.db, fx.a, id)).toMatchObject({ minPlayers: 100, maxPlayers: 999 });
		expect(updateExpansion(fx.db, fx.a, id, { maxPlayers: 100 }).maxPlayers).toBe(100);
		for (const count of [0, 1000]) {
			for (const change of [() => add('New', { maxPlayers: count }), () => updateExpansion(fx.db, fx.a, id, { minPlayers: count })]) {
				expect(change).toThrow('The number of players must be a whole number from 1 to 999.');
			}
		}
		expect(names()).toEqual(['Crowd']);
	});

	it('rejects reversed ranges, also across a change', () => {
		expectDomainError(() => add('Cities', { minPlayers: 5, maxPlayers: 3 }), 'invalid', 'maxPlayers');
		const { id } = add('Cities', { minPlayers: 3 });
		expectDomainError(() => updateExpansion(fx.db, fx.a, id, { maxPlayers: 2 }), 'invalid', 'maxPlayers');
	});

	it('allows a name only once per game, regardless of upper and lower case', () => {
		const { id } = add('Leaders');
		expectDomainError(() => add(' leaders '), 'conflict', 'name');
		const cities = add('Cities');
		expectDomainError(() => updateExpansion(fx.db, fx.a, cities.id, { name: 'LEADERS' }), 'conflict', 'name');
		expect(updateExpansion(fx.db, fx.a, id, { name: 'LEADERS' }).name).toBe('LEADERS');
		expect(add('Leaders', {}, catan.id).name).toBe('Leaders');
	});

	it('changes only the given details and empties them with null', () => {
		const expansion = add('Cities', { year: 2021, maxPlayers: 8 });
		expect(updateExpansion(fx.db, fx.a, expansion.id, { year: null })).toEqual({ ...expansion, year: null });
	});

	it('creates them together with the game, all or nothing', () => {
		const game = createGame(fx.db, fx.a, {
			title: 'Carcassonne',
			locationId: home,
			expansions: [{ name: 'Inns' }, { name: 'Abbey' }]
		});
		expect(game.expansions.map(({ name }) => name)).toEqual(['Abbey', 'Inns']);
		for (const [expansions, code] of [
			[[{ name: 'A' }, { name: 'a' }], 'conflict'],
			[[{ name: 'A', minPlayers: 4, maxPlayers: 2 }], 'invalid'],
			[[{ name: '' }], 'invalid']
		] as const) {
			expectDomainError(
				() => createGame(fx.db, fx.a, { title: 'New', locationId: home, expansions: [...expansions] }),
				code,
				'expansions'
			);
		}
		expect(searchGames(fx.db, fx.a, { text: 'new' })).toEqual([]);
	});

	it('does not exist for another account', () => {
		const { id } = add('Leaders');
		expectDomainError(() => createExpansion(fx.db, fx.a, foreign.id, { name: 'X' }), 'not_found');
		expectDomainError(() => getExpansion(fx.db, fx.b, id), 'not_found');
		expectDomainError(() => updateExpansion(fx.db, fx.b, id, { name: 'X' }), 'not_found');
		expectDomainError(() => deleteExpansion(fx.db, fx.b, id), 'not_found');
		expect(names()).toEqual(['Leaders']);
	});

	it('stay with an archived game and go away with a deleted one', () => {
		add('Leaders');
		expect(archiveGame(fx.db, fx.a, wonders.id).expansions).toHaveLength(1);
		deleteGame(fx.db, { dataDir: '/tmp/unused' } as never, fx.a, wonders.id);
		expect(count('expansions')).toBe(0);
	});
});

describe('expansions in a play', () => {
	const log = (expansionIds: number[], gameId = wonders.id) =>
		createPlay(fx.db, fx.a, { gameId, expansionIds }, NOW);
	const used = (id: number) => getPlay(fx.db, fx.a, id).expansions.map(({ name }) => name);

	it('stores each one once, sorted by name', () => {
		const [leaders, cities] = [add('Leaders').id, add('Cities').id];
		expect(log([leaders, cities, leaders]).expansions).toEqual([
			{ id: cities, name: 'Cities' },
			{ id: leaders, name: 'Leaders' }
		]);
	});

	it('rejects those of another game, another account and unknown ones, and logs nothing', () => {
		const other = add('Seafarers', {}, catan.id).id;
		const strange = createExpansion(fx.db, fx.b, foreign.id, { name: 'X' }).id;
		for (const id of [other, strange, 999]) expectDomainError(() => log([id]), 'not_found', 'expansionIds');
		expectDomainError(() => log(['x'] as never), 'invalid', 'expansionIds');
		expect(count('plays')).toBe(0);
	});

	it('replaces the list only if the change names it', () => {
		const [leaders, cities] = [add('Leaders').id, add('Cities').id];
		const { id } = log([leaders]);
		updatePlay(fx.db, fx.a, id, { note: 'x', gameId: wonders.id }, NOW);
		expect(used(id)).toEqual(['Leaders']);
		updatePlay(fx.db, fx.a, id, { expansionIds: [cities] }, NOW);
		expect(used(id)).toEqual(['Cities']);
		updatePlay(fx.db, fx.a, id, { expansionIds: [] }, NOW);
		expect(used(id)).toEqual([]);
	});

	it('starts with none for a different game, unless the change names those of the new game', () => {
		const leaders = add('Leaders').id;
		const seafarers = add('Seafarers', {}, catan.id).id;
		const { id } = log([leaders]);
		expectDomainError(
			() => updatePlay(fx.db, fx.a, id, { gameId: catan.id, expansionIds: [leaders] }, NOW),
			'not_found',
			'expansionIds'
		);
		expect(used(id)).toEqual(['Leaders']);
		updatePlay(fx.db, fx.a, id, { gameId: catan.id }, NOW);
		expect(used(id)).toEqual([]);
		updatePlay(fx.db, fx.a, id, { gameId: catan.id, expansionIds: [seafarers] }, NOW);
		expect(used(id)).toEqual(['Seafarers']);
	});

	it('keeps the name of a deleted expansion, also the latest one after renaming', () => {
		const [leaders, cities] = [add('Leaders').id, add('Cities').id];
		const { id } = log([leaders, cities]);
		updateExpansion(fx.db, fx.a, leaders, { name: 'Leaders 2' });
		deleteExpansion(fx.db, fx.a, leaders);
		expect(getPlay(fx.db, fx.a, id).expansions).toEqual([
			{ id: cities, name: 'Cities' },
			{ id: null, name: 'Leaders 2' }
		]);
		// Saving the play again does not lose it either; with a different game it makes no sense any more.
		updatePlay(fx.db, fx.a, id, { expansionIds: [] }, NOW);
		expect(used(id)).toEqual(['Leaders 2']);
		updatePlay(fx.db, fx.a, id, { gameId: catan.id }, NOW);
		expect(used(id)).toEqual([]);
	});
});
