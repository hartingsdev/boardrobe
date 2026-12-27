import { beforeEach, describe, expect, it } from 'vitest';
import { createExpansion } from '#lib/server/domain/expansions.js';
import { createGame, getGame, updateGame } from '#lib/server/domain/games.js';
import { createLocation } from '#lib/server/domain/locations.js';
import { createPlay } from '#lib/server/domain/plays.js';
import { testDb } from '../support/db.js';
import { expectDomainError } from '../support/domain.js';

const NOW = new Date('2026-12-20T12:00:00Z');

let fx: ReturnType<typeof testDb>;
let home: number;
beforeEach(() => {
	fx = testDb();
	home = createLocation(fx.db, fx.a, 'Home');
});

const all = (run: () => unknown) => {
	const first = expectDomainError(run, 'invalid');
	return [first, ...first.others].map(({ field }) => field);
};

describe('every mistake of one attempt is reported', () => {
	it('adding a game: fields of the wrong kind and the rules between the others', () => {
		const run = () =>
			createGame(fx.db, fx.a, { title: '', locationId: home, minPlayers: 4, maxPlayers: 2, minMinutes: 60, maxMinutes: 30, year: 3 });
		expect(all(run)).toEqual(['title', 'year', 'maxPlayers', 'maxMinutes']);
	});

	it('changing a game: a field that could not be read is not compared with what was stored', () => {
		const game = createGame(fx.db, fx.a, { title: 'Azul', locationId: home, minPlayers: 3, maxPlayers: 4 });
		expect(all(() => updateGame(fx.db, fx.a, game.id, { title: '', minPlayers: NaN, bestPlayers: [2] }))).toEqual([
			'title',
			'minPlayers'
		]);
		expect(all(() => updateGame(fx.db, fx.a, game.id, { maxPlayers: 2, minMinutes: 60, maxMinutes: 30 }))).toEqual([
			'maxPlayers',
			'maxMinutes'
		]);
		expect(getGame(fx.db, fx.a, game.id).maxPlayers).toBe(4);
	});

	it('an expansion with a taken name and a range the wrong way round', () => {
		const game = createGame(fx.db, fx.a, { title: 'Azul', locationId: home });
		createExpansion(fx.db, fx.a, game.id, { name: 'Glass' });
		const first = expectDomainError(
			() => createExpansion(fx.db, fx.a, game.id, { name: 'Glass', minPlayers: 4, maxPlayers: 2 }),
			'conflict',
			'name'
		);
		expect(first.others.map(({ field }) => field)).toEqual(['maxPlayers']);
		expect(all(() => createExpansion(fx.db, fx.a, game.id, { name: 'Glass', year: 3 }))).toEqual(['year', 'name']);
	});

	it('logging a play without a game and in the future', () => {
		const run = () => createPlay(fx.db, fx.a, { gameId: NaN, playedOn: '2027-01-01' }, NOW);
		expect(all(run)).toEqual(['gameId', 'playedOn']);
	});
});
