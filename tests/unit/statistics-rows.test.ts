import { describe, expect, it } from 'vitest';
import { keepListed, statisticsRows } from '#lib/games/statistics-rows.js';
import type { Game } from '#lib/shared/types.js';
import { texts } from '../support/texts';

const look = (id: number) => ({ id, title: `Game ${id}`, motif: null, categories: ['Co-op'], color: 1, imageId: 'picture' });
const game = (id: number, extra: Partial<Game> = {}) => ({ ...look(id), note: 'secret', playedBefore: null, ...extra }) as Game;

describe('statisticsRows', () => {
	it('calculates bars relative to the largest value', () => {
		const rows = statisticsRows(texts, {
			mostPlayed: [
				{ game: game(1), count: 9, rank: 1 },
				{ game: game(2), count: 1, rank: 2 }
			],
			longestAgo: [
				{ game: game(2), days: 10, rank: 1 },
				{ game: game(1), days: 1, rank: 2 },
				{ game: game(3), days: 0, rank: 3 }
			],
			neverPlayed: [game(4)],
			noPlayYet: [game(5, { playedBefore: true })],
			wins: [{ player: { id: 7, name: 'Anna' }, won: 7, plays: 12 }]
		});
		expect(rows.most).toEqual([
			{ game: look(1), rank: 1, value: '9 plays', share: 100 },
			{ game: look(2), rank: 2, value: '1 play', share: 100 / 9 }
		]);
		expect(rows.longest.map(({ rank, value, share }) => [rank, value, share])).toEqual([
			[1, '10 days ago', 100],
			[2, 'yesterday', 10],
			[3, 'today', 0]
		]);
		expect(rows.never).toEqual([{ game: look(4), rank: null, value: '', share: 0 }]);
		expect(rows.wins).toEqual([{ id: 7, name: 'Anna', value: '7 of 12' }]);
		expect(rows.open).toEqual([{ game: look(5), playedBefore: true }]);
	});

	it('copes without plays and with nothing but plays from today', () => {
		const empty = { mostPlayed: [], longestAgo: [], neverPlayed: [], noPlayYet: [], wins: [] };
		expect(statisticsRows(texts, empty)).toEqual({ most: [], longest: [], never: [], open: [], wins: [] });
		const today = { game: game(1), days: 0, rank: 1 };
		expect(statisticsRows(texts, { ...empty, longestAgo: [today] }).longest[0].share).toBe(0);
	});
});

describe('keepListed', () => {
	const rows = [1, 2, 3].map((id) => ({ game: look(id) }));

	it('leaves a selection that is still in the list unchanged (the same array, no new state)', () => {
		const selected = [3, 1];
		expect(keepListed(selected, rows)).toBe(selected);
		expect(keepListed([], rows)).toEqual([]);
	});

	it('throws out numbers that are no longer in the list and keeps the order of the others', () => {
		expect(keepListed([3, 9, 1, 7], rows)).toEqual([3, 1]);
		expect(keepListed([9], rows)).toEqual([]);
		expect(keepListed([1, 2], [])).toEqual([]);
	});
});
