import { describe, expect, it } from 'vitest';
import { keepListed, statisticsRows } from '#lib/games/statistics-rows.js';
import { PALETTES } from '#lib/games/poster.js';
import type { Game } from '#lib/games/types.js';

const game = (id: number, extra: Partial<Game> = {}) => ({ id, title: `Spiel ${id}`, color: 1, playedBefore: null, ...extra }) as Game;

describe('statisticsRows', () => {
	it('rechnet Balken im Verhältnis zum größten Wert', () => {
		const rows = statisticsRows({
			mostPlayed: [
				{ game: game(1), count: 9, rank: 1 },
				{ game: game(2), count: 3, rank: 2 }
			],
			longestAgo: [
				{ game: game(2), days: 10, rank: 1 },
				{ game: game(1), days: 1, rank: 2 },
				{ game: game(3), days: 0, rank: 3 }
			],
			neverPlayed: [game(4)],
			noPlayYet: [game(5, { playedBefore: true })]
		});
		expect(rows.oft).toEqual([
			{ id: 1, title: 'Spiel 1', rank: 1, value: '9-mal', share: 100 },
			{ id: 2, title: 'Spiel 2', rank: 2, value: '3-mal', share: 100 / 3 }
		]);
		expect(rows.lange.map(({ rank, value, share }) => [rank, value, share])).toEqual([
			[1, '10 Tage', 100],
			[2, '1 Tag', 10],
			[3, 'heute', 0]
		]);
		expect(rows.nie).toEqual([{ id: 4, title: 'Spiel 4', rank: null, value: '', share: 100 }]);
		expect(rows.offen).toEqual([{ id: 5, title: 'Spiel 5', color: PALETTES[0].sky, playedBefore: true }]);
	});

	it('kommt ohne Partien und mit lauter Partien von heute aus', () => {
		const empty = { mostPlayed: [], longestAgo: [], neverPlayed: [], noPlayYet: [] };
		expect(statisticsRows(empty)).toEqual({ oft: [], lange: [], nie: [], offen: [] });
		const today = { game: game(1), days: 0, rank: 1 };
		expect(statisticsRows({ ...empty, longestAgo: [today] }).lange[0].share).toBe(0);
	});
});

describe('keepListed', () => {
	const rows = [1, 2, 3].map((id) => ({ id, title: `Spiel ${id}`, color: PALETTES[0].sky, playedBefore: null }));

	it('lässt eine Auswahl, die noch in der Liste steht, unverändert (dasselbe Feld, kein neuer Zustand)', () => {
		const selected = [3, 1];
		expect(keepListed(selected, rows)).toBe(selected);
		expect(keepListed([], rows)).toEqual([]);
	});

	it('wirft Nummern heraus, die nicht mehr in der Liste stehen, und behält die Reihenfolge der übrigen', () => {
		expect(keepListed([3, 9, 1, 7], rows)).toEqual([3, 1]);
		expect(keepListed([9], rows)).toEqual([]);
		expect(keepListed([1, 2], [])).toEqual([]);
	});
});
