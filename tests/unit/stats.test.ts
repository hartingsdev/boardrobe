import { beforeEach, describe, expect, it } from 'vitest';
import type { Game, GameInput, PlayInput } from '#lib/shared/types.js';
import { archiveGame, createGame, getGame } from '#lib/server/domain/games.js';
import { createLocation } from '#lib/server/domain/locations.js';
import { createPlayer, setRegular } from '#lib/server/domain/players.js';
import { createPlay, deletePlay } from '#lib/server/domain/plays.js';
import { gameRank, lastPlayed, statistics } from '#lib/server/domain/stats.js';
import { testDb } from '../support/db.js';
import { expectDomainError } from '../support/domain.js';

const NOW = new Date('2026-12-18T12:00:00Z');
const TODAY = '2026-12-18';

let fx: ReturnType<typeof testDb>;
let home: number;
let homeB: number;
beforeEach(() => {
	fx = testDb();
	home = createLocation(fx.db, fx.a, 'Home');
	homeB = createLocation(fx.db, fx.b, 'Home');
});

const make = (title: string, extra: Partial<GameInput> = {}, account = fx.a): Game =>
	createGame(fx.db, account, {
		title,
		locationId: account === fx.a ? home : homeB,
		...extra
	});
/** Logs plays on the given days; one today if no days are given. */
const plays = (game: Game, days: string[] = [TODAY], account = fx.a) => {
	for (const playedOn of days) createPlay(fx.db, account, { gameId: game.id, playedOn }, NOW);
};
const times = (game: Game, n: number, day = '2026-12-01', account = fx.a) =>
	plays(game, Array.from({ length: n }, () => day), account);
const titles = (games: { game: Game }[]) => games.map((entry) => entry.game.title);

describe('statistics', () => {
	it('returns empty lists for an account without games', () => {
		expect(statistics(fx.db, fx.a, TODAY)).toEqual({
			mostPlayed: [],
			longestAgo: [],
			neverPlayed: [],
			noPlayYet: [],
			wins: []
		});
	});

	describe('mostPlayed', () => {
		it('orders by number and shares the rank on a tie: 5, 3, 3, 1 gives 1, 2, 2, 4', () => {
			const [five, threeB, threeA, one] = [make('E'), make('D'), make('C'), make('A')];
			times(five, 5);
			times(threeB, 3);
			times(threeA, 3);
			times(one, 1);
			const list = statistics(fx.db, fx.a, TODAY).mostPlayed;
			expect(list.map((entry) => [entry.game.title, entry.count, entry.rank])).toEqual([
				['E', 5, 1],
				['C', 3, 2],
				['D', 3, 2],
				['A', 1, 4]
			]);
		});

		it('sorts by title for equal numbers, umlauts next to their base letter', () => {
			for (const title of ['Zug um Zug', 'Älter', 'Azul', 'ärgern']) times(make(title), 2);
			expect(titles(statistics(fx.db, fx.a, TODAY).mostPlayed)).toEqual(['Älter', 'ärgern', 'Azul', 'Zug um Zug']);
		});

		it('includes the whole game and only games with at least one play', () => {
			const played = make('Azul', { minPlayers: 2, categories: ['Tile-laying'] });
			make('Catan');
			plays(played);
			const [entry] = statistics(fx.db, fx.a, TODAY).mostPlayed;
			expect(entry).toEqual({ game: getGame(fx.db, fx.a, played.id), count: 1, rank: 1 });
			expect(statistics(fx.db, fx.a, TODAY).mostPlayed).toHaveLength(1);
		});

		it('counts plays with players and at other places once each', () => {
			const game = make('Azul');
			createPlay(fx.db, fx.a, { gameId: game.id, newPlayers: ['Anna', 'Ben'] }, NOW);
			createPlay(fx.db, fx.a, { gameId: game.id, locationId: null }, NOW);
			expect(statistics(fx.db, fx.a, TODAY).mostPlayed[0].count).toBe(2);
		});

		it('includes archived games', () => {
			const old = make('Old');
			times(old, 4);
			archiveGame(fx.db, fx.a, old.id);
			const list = statistics(fx.db, fx.a, TODAY).mostPlayed;
			expect(list.map((entry) => [entry.game.title, entry.count, entry.rank])).toEqual([['Old', 4, 1]]);
			expect(list[0].game.archivedAt).not.toBeNull();
		});
	});

	describe('longestAgo', () => {
		it('orders by the last play that is longest ago and shares the rank for the same day', () => {
			const [a, b, c, d] = [make('Delta'), make('Beta'), make('Alpha'), make('Gamma')];
			plays(a, ['2026-12-01']);
			plays(b, ['2026-10-01']);
			plays(c, ['2026-11-01', '2026-10-15']);
			plays(d, ['2026-11-01']);
			const list = statistics(fx.db, fx.a, TODAY).longestAgo;
			expect(list.map((entry) => [entry.game.title, entry.lastPlayed, entry.days, entry.rank])).toEqual([
				['Beta', '2026-10-01', 78, 1],
				['Alpha', '2026-11-01', 47, 2],
				['Gamma', '2026-11-01', 47, 2],
				['Delta', '2026-12-01', 17, 4]
			]);
		});

		it('sorts by title for the same day, then by id', () => {
			// Two games with the same title: the one created earlier comes first.
			const [zebra, first, second, aelter] = [make('Zebra'), make('Azul'), make('Azul'), make('Älter')];
			for (const game of [zebra, first, second, aelter]) plays(game, ['2026-11-01']);
			const list = statistics(fx.db, fx.a, TODAY).longestAgo;
			expect(list.map((entry) => entry.game.id)).toEqual([aelter.id, first.id, second.id, zebra.id]);
			expect(list.every((entry) => entry.rank === 1)).toBe(true);
		});

		it('counts the days up to the given today, even across the clock change', () => {
			const game = make('Azul');
			plays(game, ['2026-03-20']);
			expect(statistics(fx.db, fx.a, '2026-03-20').longestAgo[0].days).toBe(0);
			expect(statistics(fx.db, fx.a, '2026-03-29').longestAgo[0].days).toBe(9);
			expect(statistics(fx.db, fx.a, '2026-04-01').longestAgo[0].days).toBe(12);
			expect(statistics(fx.db, fx.a, '2027-03-20').longestAgo[0].days).toBe(365);
		});

		it('takes the most recent of several plays of a game', () => {
			const game = make('Azul');
			plays(game, ['2026-01-01', '2026-12-10', '2026-06-01']);
			expect(statistics(fx.db, fx.a, TODAY).longestAgo[0]).toMatchObject({ lastPlayed: '2026-12-10', days: 8 });
		});

		it('leaves out archived games and games without a play', () => {
			const old = make('Old');
			plays(old, ['2020-01-01']);
			archiveGame(fx.db, fx.a, old.id);
			make('New');
			expect(statistics(fx.db, fx.a, TODAY).longestAgo).toEqual([]);
		});
	});

	describe('neverPlayed and noPlayYet', () => {
		it('separates games without a play by “played before”', () => {
			make('Never', { playedBefore: false });
			make('Earlier', { playedBefore: true });
			make('Unknown');
			make('Also never', { playedBefore: false });
			plays(make('With a play', { playedBefore: false }));
			const stats = statistics(fx.db, fx.a, TODAY);
			expect(stats.neverPlayed.map((game) => game.title)).toEqual(['Also never', 'Never']);
			expect(stats.noPlayYet.map((game) => game.title)).toEqual(['Earlier', 'Unknown']);
		});

		it('lists a game with a play in neither of the two lists', () => {
			plays(make('Azul', { playedBefore: false }));
			plays(make('Catan', { playedBefore: true }));
			plays(make('Wizard'));
			const stats = statistics(fx.db, fx.a, TODAY);
			expect(stats.neverPlayed).toEqual([]);
			expect(stats.noPlayYet).toEqual([]);
		});

		it('lists whole games and sorts by title, umlauts next to their base letter', () => {
			const zug = make('Zug um Zug', { playedBefore: false, categories: ['Route'] });
			const aelter = make('Älter', { playedBefore: false });
			const stats = statistics(fx.db, fx.a, TODAY);
			expect(stats.neverPlayed).toEqual([getGame(fx.db, fx.a, aelter.id), getGame(fx.db, fx.a, zug.id)]);
		});

		it('includes archived games without a play nowhere', () => {
			const never = make('Never', { playedBefore: false });
			const unknown = make('Unknown');
			archiveGame(fx.db, fx.a, never.id);
			archiveGame(fx.db, fx.a, unknown.id);
			const stats = statistics(fx.db, fx.a, TODAY);
			expect(stats).toEqual({ mostPlayed: [], longestAgo: [], neverPlayed: [], noPlayYet: [], wins: [] });
		});

		it('moves a game back into the list after its last play is deleted', () => {
			const game = make('Azul', { playedBefore: false });
			createPlay(fx.db, fx.a, { gameId: game.id }, NOW);
			expect(statistics(fx.db, fx.a, TODAY).neverPlayed).toEqual([]);
			const [only] = fx.db.prepare('SELECT id FROM plays').all() as { id: number }[];
			deletePlay(fx.db, fx.a, only.id);
			expect(statistics(fx.db, fx.a, TODAY).neverPlayed.map((g) => g.title)).toEqual(['Azul']);
		});
	});

	describe('wins', () => {
		const line = (account = fx.a) => statistics(fx.db, account, TODAY).wins.map(({ player, won, plays }) => [player.name, won, plays]);

		it('counts per regular player the wins and their plays with a result, by name', () => {
			const azul = make('Azul');
			const coop = make('Pandemic', { mode: 'cooperative' });
			const [ben, anna, cem] = ['Ben', 'Anna', 'Cem'].map((name) => createPlayer(fx.db, fx.a, name));
			const log = (input: Partial<PlayInput>) => createPlay(fx.db, fx.a, { gameId: azul.id, playerIds: [anna, ben], ...input }, NOW);
			log({});
			log({ gameId: coop.id });
			expect(line()).toEqual([]);
			log({ winners: ['Ben'] });
			log({ winners: ['Anna', 'Ben'] });
			log({ playerIds: [ben], guests: ['Jonas'], winners: ['Jonas'] });
			log({ gameId: coop.id, won: true });
			log({ gameId: coop.id, won: false });
			log({ playerIds: [cem] });
			expect(line()).toEqual([['Anna', 2, 4], ['Ben', 3, 5]]);
			setRegular(fx.db, fx.a, ben, false);
			expect(line()).toEqual([['Anna', 2, 4]]);
		});

		it('shows somebody who never won, and nothing of another account', () => {
			const theirs = make('Catan', {}, fx.b);
			createPlay(fx.db, fx.b, { gameId: theirs.id, newPlayers: ['Zoe', 'Yan'], winners: ['Zoe'] }, NOW);
			expect(line()).toEqual([]);
			expect(line(fx.b)).toEqual([['Yan', 0, 1], ['Zoe', 1, 1]]);
		});
	});

	it('evaluates only its own account', () => {
		const mine = make('Azul', { playedBefore: false });
		const unplayed = make('Never', { playedBefore: false });
		const theirs = make('Catan', {}, fx.b);
		times(mine, 2);
		times(theirs, 7, '2026-12-01', fx.b);
		const a = statistics(fx.db, fx.a, TODAY);
		expect(titles(a.mostPlayed)).toEqual(['Azul']);
		expect(a.mostPlayed[0]).toMatchObject({ count: 2, rank: 1 });
		expect(titles(a.longestAgo)).toEqual(['Azul']);
		expect(a.neverPlayed.map((game) => game.id)).toEqual([unplayed.id]);
		expect(a.noPlayYet).toEqual([]);
		const b = statistics(fx.db, fx.b, TODAY);
		expect(titles(b.mostPlayed)).toEqual(['Catan']);
		expect(b.mostPlayed[0]).toMatchObject({ count: 7, rank: 1 });
	});
});

describe('gameRank', () => {
	it('returns rank, number of games played and plays', () => {
		const [five, threeB, threeA, one, none] = [make('E'), make('D'), make('C'), make('A'), make('N')];
		times(five, 5);
		times(threeB, 3);
		times(threeA, 3);
		times(one, 1);
		expect(gameRank(fx.db, fx.a, five.id)).toEqual({ rank: 1, of: 4, count: 5 });
		expect(gameRank(fx.db, fx.a, threeA.id)).toEqual({ rank: 2, of: 4, count: 3 });
		expect(gameRank(fx.db, fx.a, threeB.id)).toEqual({ rank: 2, of: 4, count: 3 });
		expect(gameRank(fx.db, fx.a, one.id)).toEqual({ rank: 4, of: 4, count: 1 });
		expect(gameRank(fx.db, fx.a, none.id)).toBeNull();
	});

	it('agrees with the ranks of the statistics', () => {
		for (const [title, n] of [['A', 4], ['B', 2], ['C', 2], ['D', 1], ['E', 4]] as const) times(make(title), n);
		for (const entry of statistics(fx.db, fx.a, TODAY).mostPlayed) {
			expect(gameRank(fx.db, fx.a, entry.game.id)).toEqual({ rank: entry.rank, of: 5, count: entry.count });
		}
	});

	it('counts archived games and leaves out games without a play', () => {
		const old = make('Old');
		const current = make('Azul');
		make('Never played');
		times(old, 4);
		times(current, 2);
		archiveGame(fx.db, fx.a, old.id);
		expect(gameRank(fx.db, fx.a, current.id)).toEqual({ rank: 2, of: 2, count: 2 });
		expect(gameRank(fx.db, fx.a, old.id)).toEqual({ rank: 1, of: 2, count: 4 });
	});

	it('follows the deletion of plays', () => {
		const a = make('Azul');
		const b = make('Catan');
		times(a, 1);
		times(b, 2);
		expect(gameRank(fx.db, fx.a, a.id)).toEqual({ rank: 2, of: 2, count: 1 });
		const [first] = fx.db.prepare('SELECT id FROM plays WHERE game_id = ?').all(a.id) as { id: number }[];
		deletePlay(fx.db, fx.a, first.id);
		expect(gameRank(fx.db, fx.a, a.id)).toBeNull();
		expect(gameRank(fx.db, fx.a, b.id)).toEqual({ rank: 1, of: 1, count: 2 });
	});

	it('counts only plays of its own account and does not find other people’s games', () => {
		const mine = make('Azul');
		const theirs = make('Catan', {}, fx.b);
		times(mine, 1);
		times(theirs, 9, '2026-12-01', fx.b);
		expect(gameRank(fx.db, fx.a, mine.id)).toEqual({ rank: 1, of: 1, count: 1 });
		expectDomainError(() => gameRank(fx.db, fx.a, theirs.id), 'not_found');
		expectDomainError(() => gameRank(fx.db, fx.a, 99999), 'not_found');
	});
});

describe('lastPlayed', () => {
	it('returns the latest day per game, only for games with plays and only of this account', () => {
		const [azul, catan] = [make('Azul'), make('Catan')];
		make('Never played');
		plays(azul, ['2026-12-01', '2026-12-10', '2026-11-30']);
		plays(catan, ['2025-01-05']);
		const foreign = make('Azul', {}, fx.b);
		plays(foreign, ['2026-12-15'], fx.b);
		expect(lastPlayed(fx.db, fx.a)).toEqual(new Map([[azul.id, '2026-12-10'], [catan.id, '2025-01-05']]));
		expect(lastPlayed(fx.db, fx.b)).toEqual(new Map([[foreign.id, '2026-12-15']]));
	});
});
