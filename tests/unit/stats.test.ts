import { beforeEach, describe, expect, it } from 'vitest';
import type { Game, GameInput } from '#lib/games/types.js';
import { archiveGame, createGame, getGame } from '#lib/server/domain/games.js';
import { createLocation } from '#lib/server/domain/locations.js';
import { createPlay, deletePlay } from '#lib/server/domain/plays.js';
import { gameRank, statistics } from '#lib/server/domain/stats.js';
import { testDb } from '../support/db.js';
import { expectDomainError } from '../support/domain.js';

const NOW = new Date('2026-12-18T12:00:00Z');
const TODAY = '2026-12-18';

let fx: ReturnType<typeof testDb>;
let home: number;
let homeB: number;
beforeEach(() => {
	fx = testDb();
	home = createLocation(fx.db, fx.a, 'Zuhause');
	homeB = createLocation(fx.db, fx.b, 'Zuhause');
});

const make = (title: string, extra: Partial<GameInput> = {}, account = fx.a): Game =>
	createGame(fx.db, account, {
		title,
		locationId: account === fx.a ? home : homeB,
		...extra
	});
/** Trägt die Partien an den genannten Tagen ein; ohne Tage eine heute. */
const plays = (game: Game, days: string[] = [TODAY], account = fx.a) => {
	for (const playedOn of days) createPlay(fx.db, account, { gameId: game.id, playedOn }, NOW);
};
const times = (game: Game, n: number, day = '2026-12-01', account = fx.a) =>
	plays(game, Array.from({ length: n }, () => day), account);
const titles = (games: { game: Game }[]) => games.map((entry) => entry.game.title);

describe('statistics', () => {
	it('liefert leere Listen für ein Konto ohne Spiele', () => {
		expect(statistics(fx.db, fx.a, TODAY)).toEqual({
			mostPlayed: [],
			longestAgo: [],
			neverPlayed: [],
			noPlayYet: []
		});
	});

	describe('mostPlayed', () => {
		it('ordnet nach Anzahl und teilt bei Gleichstand den Platz: 5, 3, 3, 1 ergibt 1, 2, 2, 4', () => {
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

		it('sortiert bei gleicher Anzahl deutsch nach Titel', () => {
			for (const title of ['Zug um Zug', 'Älter', 'Azul', 'ärgern']) times(make(title), 2);
			expect(titles(statistics(fx.db, fx.a, TODAY).mostPlayed)).toEqual(['Älter', 'ärgern', 'Azul', 'Zug um Zug']);
		});

		it('führt das ganze Spiel auf und nur Spiele mit mindestens einer Partie', () => {
			const played = make('Azul', { minPlayers: 2, tags: ['Legespiel'] });
			make('Catan');
			plays(played);
			const [entry] = statistics(fx.db, fx.a, TODAY).mostPlayed;
			expect(entry).toEqual({ game: getGame(fx.db, fx.a, played.id), count: 1, rank: 1 });
			expect(statistics(fx.db, fx.a, TODAY).mostPlayed).toHaveLength(1);
		});

		it('zählt Partien mit Mitspielern und an anderen Orten je einmal', () => {
			const game = make('Azul');
			createPlay(fx.db, fx.a, { gameId: game.id, newPlayers: ['Anna', 'Ben'] }, NOW);
			createPlay(fx.db, fx.a, { gameId: game.id, locationId: null }, NOW);
			expect(statistics(fx.db, fx.a, TODAY).mostPlayed[0].count).toBe(2);
		});

		it('nimmt archivierte Spiele mit auf', () => {
			const old = make('Alt');
			times(old, 4);
			archiveGame(fx.db, fx.a, old.id);
			const list = statistics(fx.db, fx.a, TODAY).mostPlayed;
			expect(list.map((entry) => [entry.game.title, entry.count, entry.rank])).toEqual([['Alt', 4, 1]]);
			expect(list[0].game.archivedAt).not.toBeNull();
		});
	});

	describe('longestAgo', () => {
		it('ordnet nach der letzten Partie, die am längsten her ist, und teilt bei gleichem Tag den Platz', () => {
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

		it('sortiert bei gleichem Tag nach Titel, dann nach Nummer', () => {
			// Zwei Spiele mit demselben Titel: das früher angelegte kommt zuerst.
			const [zebra, first, second, aelter] = [make('Zebra'), make('Azul'), make('Azul'), make('Älter')];
			for (const game of [zebra, first, second, aelter]) plays(game, ['2026-11-01']);
			const list = statistics(fx.db, fx.a, TODAY).longestAgo;
			expect(list.map((entry) => entry.game.id)).toEqual([aelter.id, first.id, second.id, zebra.id]);
			expect(list.every((entry) => entry.rank === 1)).toBe(true);
		});

		it('zählt die Tage bis zum übergebenen Heute, auch über die Zeitumstellung', () => {
			const game = make('Azul');
			plays(game, ['2026-03-20']);
			expect(statistics(fx.db, fx.a, '2026-03-20').longestAgo[0].days).toBe(0);
			expect(statistics(fx.db, fx.a, '2026-03-29').longestAgo[0].days).toBe(9);
			expect(statistics(fx.db, fx.a, '2026-04-01').longestAgo[0].days).toBe(12);
			expect(statistics(fx.db, fx.a, '2027-03-20').longestAgo[0].days).toBe(365);
		});

		it('nimmt die jüngste von mehreren Partien eines Spiels', () => {
			const game = make('Azul');
			plays(game, ['2026-01-01', '2026-12-10', '2026-06-01']);
			expect(statistics(fx.db, fx.a, TODAY).longestAgo[0]).toMatchObject({ lastPlayed: '2026-12-10', days: 8 });
		});

		it('lässt archivierte Spiele und Spiele ohne Partie weg', () => {
			const old = make('Alt');
			plays(old, ['2020-01-01']);
			archiveGame(fx.db, fx.a, old.id);
			make('Neu');
			expect(statistics(fx.db, fx.a, TODAY).longestAgo).toEqual([]);
		});
	});

	describe('neverPlayed und noPlayYet', () => {
		it('trennt Spiele ohne Partie nach „vorher gespielt“', () => {
			make('Nie', { playedBefore: false });
			make('Früher', { playedBefore: true });
			make('Unbekannt');
			make('Gespielt', { playedBefore: false });
			plays(make('Mit Partie', { playedBefore: false }));
			const stats = statistics(fx.db, fx.a, TODAY);
			expect(stats.neverPlayed.map((game) => game.title)).toEqual(['Gespielt', 'Nie']);
			expect(stats.noPlayYet.map((game) => game.title)).toEqual(['Früher', 'Unbekannt']);
		});

		it('führt ein Spiel mit Partie in keiner der beiden Listen', () => {
			plays(make('Azul', { playedBefore: false }));
			plays(make('Catan', { playedBefore: true }));
			plays(make('Wizard'));
			const stats = statistics(fx.db, fx.a, TODAY);
			expect(stats.neverPlayed).toEqual([]);
			expect(stats.noPlayYet).toEqual([]);
		});

		it('führt ganze Spiele und sortiert deutsch nach Titel', () => {
			const zug = make('Zug um Zug', { playedBefore: false, tags: ['Strecke'] });
			const aelter = make('Älter', { playedBefore: false });
			const stats = statistics(fx.db, fx.a, TODAY);
			expect(stats.neverPlayed).toEqual([getGame(fx.db, fx.a, aelter.id), getGame(fx.db, fx.a, zug.id)]);
		});

		it('nimmt archivierte Spiele ohne Partie nirgends auf', () => {
			const never = make('Nie', { playedBefore: false });
			const unknown = make('Unbekannt');
			archiveGame(fx.db, fx.a, never.id);
			archiveGame(fx.db, fx.a, unknown.id);
			const stats = statistics(fx.db, fx.a, TODAY);
			expect(stats).toEqual({ mostPlayed: [], longestAgo: [], neverPlayed: [], noPlayYet: [] });
		});

		it('rückt ein Spiel nach dem Löschen seiner letzten Partie wieder in die Liste', () => {
			const game = make('Azul', { playedBefore: false });
			createPlay(fx.db, fx.a, { gameId: game.id }, NOW);
			expect(statistics(fx.db, fx.a, TODAY).neverPlayed).toEqual([]);
			const [only] = fx.db.prepare('SELECT id FROM plays').all() as { id: number }[];
			deletePlay(fx.db, fx.a, only.id);
			expect(statistics(fx.db, fx.a, TODAY).neverPlayed.map((g) => g.title)).toEqual(['Azul']);
		});
	});

	it('wertet nur das eigene Konto aus', () => {
		const mine = make('Azul', { playedBefore: false });
		const unplayed = make('Nie', { playedBefore: false });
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
	it('liefert Platz, Anzahl der bespielten Spiele und Partien', () => {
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

	it('stimmt mit den Plätzen der Statistik überein', () => {
		for (const [title, n] of [['A', 4], ['B', 2], ['C', 2], ['D', 1], ['E', 4]] as const) times(make(title), n);
		for (const entry of statistics(fx.db, fx.a, TODAY).mostPlayed) {
			expect(gameRank(fx.db, fx.a, entry.game.id)).toEqual({ rank: entry.rank, of: 5, count: entry.count });
		}
	});

	it('zählt archivierte Spiele mit und lässt Spiele ohne Partie aus', () => {
		const old = make('Alt');
		const current = make('Azul');
		make('Nie gespielt');
		times(old, 4);
		times(current, 2);
		archiveGame(fx.db, fx.a, old.id);
		expect(gameRank(fx.db, fx.a, current.id)).toEqual({ rank: 2, of: 2, count: 2 });
		expect(gameRank(fx.db, fx.a, old.id)).toEqual({ rank: 1, of: 2, count: 4 });
	});

	it('folgt dem Löschen von Partien', () => {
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

	it('zählt nur Partien des eigenen Kontos und findet fremde Spiele nicht', () => {
		const mine = make('Azul');
		const theirs = make('Catan', {}, fx.b);
		times(mine, 1);
		times(theirs, 9, '2026-12-01', fx.b);
		expect(gameRank(fx.db, fx.a, mine.id)).toEqual({ rank: 1, of: 1, count: 1 });
		expectDomainError(() => gameRank(fx.db, fx.a, theirs.id), 'not_found');
		expectDomainError(() => gameRank(fx.db, fx.a, 99999), 'not_found');
	});
});
