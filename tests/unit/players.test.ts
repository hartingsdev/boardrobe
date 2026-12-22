import { beforeEach, describe, expect, it } from 'vitest';
import { createLocation, listLocations } from '#lib/server/domain/locations.js';
import {
	allPlayers,
	createPlayer,
	deletePlayer,
	formerPlayers,
	listPlayers,
	playersByLastPlay,
	renamePlayer,
	requirePlayer,
	setRegular
} from '#lib/server/domain/players.js';
import { createGame, getGame, updateGame } from '#lib/server/domain/games.js';
import { createPlay, newestPlays } from '#lib/server/domain/plays.js';
import type { Owner } from '#lib/server/scope.js';
import { testDb } from '../support/db.js';
import { expectDomainError } from '../support/domain.js';

let fx: ReturnType<typeof testDb>;
beforeEach(() => {
	fx = testDb();
});

const names = (rows: { name: string }[]) => rows.map((row) => row.name);

/** Logs a play with the player. */
function addPlay(owner: Owner, playerId: number): void {
	const { db } = fx;
	const location = listLocations(db, owner)[0]?.id ?? createLocation(db, owner, 'Home');
	const game = createGame(db, owner, { title: 'Azul', locationId: location });
	createPlay(db, owner, { gameId: game.id, playerIds: [playerId] }, new Date());
}

describe('createPlayer and listPlayers', () => {
	it('creates players and lists them by name, sorting umlauts with their base letter', () => {
		const { db, a } = fx;
		const zoe = createPlayer(db, a, 'Zoë');
		const anna = createPlayer(db, a, 'anna');
		const aenne = createPlayer(db, a, 'Änne');
		expect(listPlayers(db, a)).toEqual([
			{ id: anna, name: 'anna' },
			{ id: aenne, name: 'Änne' },
			{ id: zoe, name: 'Zoë' }
		]);
	});

	it('trims the name', () => {
		const { db, a } = fx;
		createPlayer(db, a, '  Anna ');
		expect(names(listPlayers(db, a))).toEqual(['Anna']);
	});

	it('rejects empty, too long and wrong names with the field name', () => {
		const { db, a } = fx;
		expectDomainError(() => createPlayer(db, a, ''), 'invalid', 'name');
		expectDomainError(() => createPlayer(db, a, '  '), 'invalid', 'name');
		expectDomainError(() => createPlayer(db, a, 'x'.repeat(201)), 'invalid', 'name');
		expectDomainError(() => createPlayer(db, a, null as unknown as string), 'invalid', 'name');
		expect(listPlayers(db, a)).toEqual([]);
	});

	it('recognises “Anna” and “ ANNA” as the same name, but only in the same account', () => {
		const { db, a, b } = fx;
		createPlayer(db, a, 'Anna');
		const error = expectDomainError(() => createPlayer(db, a, ' ANNA'), 'conflict', 'name');
		expect(error.message).toBe('There is already a player called “ANNA”.');
		createPlayer(db, b, 'Anna');
		expect(names(listPlayers(db, b))).toEqual(['Anna']);
	});

	it('shows the other account nothing', () => {
		const { db, a, b } = fx;
		createPlayer(db, a, 'Anna');
		expect(listPlayers(db, b)).toEqual([]);
	});
});

describe('renamePlayer', () => {
	it('renames, even if the player has plays', () => {
		const { db, a } = fx;
		const id = createPlayer(db, a, 'Anna');
		addPlay(a, id);
		renamePlayer(db, a, id, ' Anne ');
		expect(names(listPlayers(db, a))).toEqual(['Anne']);
	});

	it('allows changing only the spelling and rejects names already used in the account', () => {
		const { db, a } = fx;
		const anna = createPlayer(db, a, 'anna');
		createPlayer(db, a, 'Ben');
		renamePlayer(db, a, anna, 'Anna');
		expectDomainError(() => renamePlayer(db, a, anna, 'BEN'), 'conflict', 'name');
		expect(names(listPlayers(db, a))).toEqual(['Anna', 'Ben']);
	});

	it('rejects invalid names', () => {
		const { db, a } = fx;
		const id = createPlayer(db, a, 'Anna');
		expectDomainError(() => renamePlayer(db, a, id, ''), 'invalid', 'name');
	});

	it('does not know unknown players', () => {
		expectDomainError(() => renamePlayer(fx.db, fx.a, 9999, 'Anna'), 'not_found');
	});
});

describe('deletePlayer', () => {
	it('deletes a player without plays', () => {
		const { db, a } = fx;
		const id = createPlayer(db, a, 'Anna');
		createPlayer(db, a, 'Ben');
		deletePlayer(db, a, id);
		expect(names(listPlayers(db, a))).toEqual(['Ben']);
	});

	it('gives conflict for a player with plays and leaves the player in place', () => {
		const { db, a } = fx;
		const id = createPlayer(db, a, 'Anna');
		addPlay(a, id);
		const error = expectDomainError(() => deletePlayer(db, a, id), 'conflict');
		expect(error.message).toBe('This player appears in logged plays. Take them off the list instead; the plays keep the name.');
		expect(names(listPlayers(db, a))).toEqual(['Anna']);
	});

	it('does not know unknown players', () => {
		expectDomainError(() => deletePlayer(fx.db, fx.a, 9999), 'not_found');
	});
});

describe('off the list and back', () => {
	it('loses neither plays nor the knowledge of who can explain a game', () => {
		const { db, a } = fx;
		const anna = createPlayer(db, a, 'Anna');
		const ben = createPlayer(db, a, 'Ben');
		addPlay(a, anna);
		const game = createGame(db, a, { title: 'Catan', locationId: listLocations(db, a)[0].id, explainerIds: [anna] });
		setRegular(db, a, anna, false);
		setRegular(db, a, anna, false);
		expect(listPlayers(db, a)).toEqual([{ id: ben, name: 'Ben' }]);
		expect(playersByLastPlay(db, a)).toEqual([{ id: ben, name: 'Ben' }]);
		expect(formerPlayers(db, a)).toEqual([{ id: anna, name: 'Anna' }]);
		expect(allPlayers(db, a)).toEqual([
			{ id: anna, name: 'Anna', regular: false },
			{ id: ben, name: 'Ben', regular: true }
		]);
		expect(newestPlays(db, a)[0].players).toEqual([{ id: anna, name: 'Anna' }]);
		// Saving the form of the game sends the names; that does not put anybody back on the list.
		expect(updateGame(db, a, game.id, { explainerIds: [], newExplainers: ['Anna'] }).explainerIds).toEqual([anna]);
		expect(getGame(db, a, game.id).explainerIds).toEqual([anna]);
		expect(names(listPlayers(db, a))).toEqual(['Ben']);
		setRegular(db, a, anna, true);
		expect(names(listPlayers(db, a))).toEqual(['Anna', 'Ben']);
	});

	it('adding the name again brings the same player back; renaming another one to it says why not', () => {
		const { db, a } = fx;
		const anna = createPlayer(db, a, 'Anna');
		const ben = createPlayer(db, a, 'Ben');
		setRegular(db, a, anna, false);
		const error = expectDomainError(() => renamePlayer(db, a, ben, 'ANNA'), 'conflict', 'name');
		expect(error.message).toContain('no longer on the list');
		expect(createPlayer(db, a, ' anna ')).toBe(anna);
		expect(listPlayers(db, a)).toContainEqual({ id: anna, name: 'Anna' });
	});
});

describe('requirePlayer', () => {
	it('lets the account’s own players through and otherwise gives not_found', () => {
		const { db, a, b } = fx;
		const mine = createPlayer(db, a, 'Anna');
		expect(() => requirePlayer(db, a, mine)).not.toThrow();
		expectDomainError(() => requirePlayer(db, b, mine), 'not_found');
		expectDomainError(() => requirePlayer(db, a, 9999), 'not_found');
		expectDomainError(() => requirePlayer(db, b, mine, 'playerIds'), 'not_found', 'playerIds');
	});
});

describe('someone else’s players', () => {
	type Call = (db: typeof fx.db, account: Owner, id: number) => void;
	const calls: [string, Call][] = [
		['renamePlayer', (db, account, id) => renamePlayer(db, account, id, 'New')],
		['deletePlayer', (db, account, id) => deletePlayer(db, account, id)],
		['setRegular', (db, account, id) => setRegular(db, account, id, false)]
	];

	it.each(calls)('give not_found for %s and change nothing', (_name, call) => {
		const { db, a, b } = fx;
		const mine = createPlayer(db, a, 'Anna');
		createPlayer(db, b, 'Anna');
		const before = JSON.stringify([listPlayers(db, a), listPlayers(db, b)]);
		expectDomainError(() => call(db, b, mine), 'not_found');
		expect(JSON.stringify([listPlayers(db, a), listPlayers(db, b)])).toBe(before);
	});
});

describe('playersByLastPlay', () => {
	it('puts those who played most recently first, then everyone else by name', () => {
		const { db, a, b } = fx;
		const ids = Object.fromEntries(['Anna', 'Ben', 'Cem', 'Dana', 'Änne'].map((name) => [name, createPlayer(db, a, name)]));
		const game = createGame(db, a, { title: 'Azul', locationId: createLocation(db, a, 'Home') }).id;
		const on = (playedOn: string, ...playerIds: number[]) => createPlay(db, a, { gameId: game, playedOn, playerIds }, new Date());
		on('2026-11-01', ids.Ben, ids.Dana);
		on('2026-10-01', ids.Cem, ids.Ben);
		addPlay(b, createPlayer(db, b, 'Other'));
		expect(playersByLastPlay(db, a)).toEqual(
			['Ben', 'Dana', 'Cem', 'Anna', 'Änne'].map((name) => ({ id: ids[name], name }))
		);
	});
});

describe('renaming a player to the name of a guest', () => {
	const log = (owner: Owner, input: { playerIds: number[]; guests: string[] }) => {
		const locationId = createLocation(fx.db, owner, `Place ${input.guests.join()} ${owner.accountId}`);
		const game = createGame(fx.db, owner, { title: 'Azul', locationId });
		return createPlay(fx.db, owner, { gameId: game.id, ...input }, new Date('2026-12-18T12:00:00Z'));
	};

	it('is refused if both were in the same play: otherwise two people would become one', () => {
		const ben = createPlayer(fx.db, fx.a, 'Ben');
		log(fx.a, { playerIds: [ben], guests: ['Jonas'] });
		const { message } = expectDomainError(() => renamePlayer(fx.db, fx.a, ben, ' JONAS '), 'conflict', 'name');
		// Otherwise the person would have to look through the whole diary.
		expect(message).toContain('“Azul” on 18 Dec 2026');
		expect(names(listPlayers(fx.db, fx.a))).toEqual(['Ben']);
		expect(names(newestPlays(fx.db, fx.a)[0].guests)).toEqual(['Jonas']);
	});

	it('is allowed if they never played together, also with such a guest in another account', () => {
		const ben = createPlayer(fx.db, fx.a, 'Ben');
		log(fx.a, { playerIds: [ben], guests: ['Eva'] });
		log(fx.a, { playerIds: [], guests: ['Jonas'] });
		log(fx.b, { playerIds: [createPlayer(fx.db, fx.b, 'Ben')], guests: ['Jonas'] });
		renamePlayer(fx.db, fx.a, ben, 'Jonas');
		expect(names(listPlayers(fx.db, fx.a))).toEqual(['Jonas']);
	});
});
