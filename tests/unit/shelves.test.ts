import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { rating } from '#lib/games/rating.js';
import { buildShelves, type ShelfFilter } from '#lib/games/shelves.js';
import type { Game } from '#lib/shared/types.js';
import { texts } from '../support/texts';

let nextId = 1;
const item = (title: string, over: Partial<Game> = {}): Game => ({
	id: nextId++,
	title,
	locationId: 1,
	locationIds: [1],
	minPlayers: null,
	maxPlayers: null,
	bestPlayers: [],
	poorPlayers: [],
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
	tags: [],
	estimated: [],
	note: null,
	color: null,
	motif: null,
	playedBefore: null,
	imageId: null,
	archivedAt: null,
	...over
});

const NO_FILTER: ShelfFilter = { text: '', players: null, minutes: null, locationId: null };
const shelves = (games: Game[], f: Partial<ShelfFilter> = {}) =>
	buildShelves(games, { ...NO_FILTER, ...f });
const shelf = (result: ReturnType<typeof shelves>, key: string) =>
	result.find((entry) => entry.key === key)?.games.map((game) => game.title);
const keys = (result: ReturnType<typeof shelves>) => result.map((entry) => entry.key);

describe('rating', () => {
	const lists = (bestPlayers: number[], poorPlayers: number[]) => ({ bestPlayers, poorPlayers });

	it('says “best” if the number of players is in the “best with” list', () => {
		expect(rating(lists([3, 4], [2]), 3)).toBe('best');
		expect(rating(lists([3, 4], [2]), 4)).toBe('best');
	});

	it('says “poor” if the number of players is in the “not great with” list', () => {
		expect(rating(lists([3, 4], [2, 6]), 2)).toBe('poor');
		expect(rating(lists([3, 4], [2, 6]), 6)).toBe('poor');
	});

	it('says nothing otherwise: neither in a list nor with empty lists', () => {
		expect(rating(lists([3, 4], [2]), 5)).toBeNull();
		expect(rating(lists([], []), 3)).toBeNull();
		expect(rating(lists([3], []), 2)).toBeNull();
	});

	it('compares whole numbers, not parts: 1 is not in [10, 11]', () => {
		expect(rating(lists([10, 11], []), 1)).toBeNull();
		expect(rating(lists([], [10]), 10)).toBe('poor');
	});

	it('only needs the two lists from the game', () => {
		expect(rating(item('Azul', { bestPlayers: [2] }), 2)).toBe('best');
	});
});

describe('buildShelves', () => {
	describe('shelves by playing time', () => {
		it('puts 30, 31, 60 and 61 minutes on short, medium, medium and long', () => {
			const result = shelves([
				item('A30', { maxMinutes: 30 }),
				item('B31', { maxMinutes: 31 }),
				item('C60', { maxMinutes: 60 }),
				item('D61', { maxMinutes: 61 })
			]);
			expect(shelf(result, 'short')).toEqual(['A30']);
			expect(shelf(result, 'medium')).toEqual(['B31', 'C60']);
			expect(shelf(result, 'long')).toEqual(['D61']);
			expect(shelf(result, 'unknown')).toBeUndefined();
		});

		it('puts games without a playing time under “Missing details”', () => {
			const result = shelves([item('Azul'), item('Catan', { maxMinutes: 45 })]);
			expect(shelf(result, 'unknown')).toEqual(['Azul']);
			expect(shelf(result, 'medium')).toEqual(['Catan']);
		});

		it('has key, title and order of the shelves; empty shelves are left out', () => {
			const all = shelves([
				item('Z', { maxMinutes: 30 }),
				item('Y', { maxMinutes: 45 }),
				item('X', { maxMinutes: 90 }),
				item('W')
			]);
			expect(all.map((entry) => [entry.key, texts.games.shelves[entry.key]])).toEqual([
				['short', 'Up to 30 min'],
				['medium', '30 to 60 min'],
				['long', 'Over 1 hour'],
				['unknown', 'Missing details']
			]);
			expect(keys(shelves([item('X', { maxMinutes: 90 }), item('Z', { maxMinutes: 10 })]))).toEqual([
				'short',
				'long'
			]);
			expect(shelves([])).toEqual([]);
		});

		it('measures the longest playing time, otherwise the shortest', () => {
			const result = shelves([
				item('Range', { minMinutes: 20, maxMinutes: 45 }),
				item('Only from', { minMinutes: 20 }),
				item('Only up to', { maxMinutes: 90 })
			]);
			expect(shelf(result, 'short')).toEqual(['Only from']);
			expect(shelf(result, 'medium')).toEqual(['Range']);
			expect(shelf(result, 'long')).toEqual(['Only up to']);
		});

		it('sorts alphabetically with umlauts next to their base letters, in a tie by number', () => {
			const first = item('Azul', { maxMinutes: 20 });
			const second = item('Azul', { maxMinutes: 20 });
			const result = shelves([
				item('Zoo', { maxMinutes: 20 }),
				second,
				item('Älter', { maxMinutes: 20 }),
				first,
				item('ärgern', { maxMinutes: 20 })
			]);
			expect(shelf(result, 'short')).toEqual(['Älter', 'ärgern', 'Azul', 'Azul', 'Zoo']);
			expect(result[0].games[2]).toBe(first);
			expect(result[0].games[3]).toBe(second);
		});

		it('keeps the entries themselves and does not change the list passed in', () => {
			const list = [item('B', { maxMinutes: 20 }), item('A', { maxMinutes: 20 })];
			const copy = [...list];
			const result = shelves(list);
			expect(list).toEqual(copy);
			expect(list[0]).toBe(copy[0]);
			expect(result[0].games[0]).toBe(list[1]);
		});
	});

	describe('number of players', () => {
		const field = (extra: Partial<Game>) => item('Game', { maxMinutes: 20, ...extra });

		it('keeps 2–4 for 4 players and removes 5–8', () => {
			const result = shelves(
				[
					item('Fits', { minPlayers: 2, maxPlayers: 4, maxMinutes: 20 }),
					item('Too many', { minPlayers: 5, maxPlayers: 8, maxMinutes: 20 })
				],
				{ players: 4 }
			);
			expect(shelf(result, 'short')).toEqual(['Fits']);
			expect(keys(result)).toEqual(['short']);
		});

		it('keeps the limits themselves and removes what just misses them', () => {
			const fits = (min: number, max: number, players: number) =>
				shelves([field({ minPlayers: min, maxPlayers: max })], { players }).length === 1;
			expect(fits(2, 4, 2)).toBe(true);
			expect(fits(2, 4, 4)).toBe(true);
			expect(fits(2, 4, 1)).toBe(false);
			expect(fits(2, 4, 5)).toBe(false);
			expect(fits(1, 1, 1)).toBe(true);
		});

		it('puts games without a player count under “Missing details”', () => {
			const result = shelves([item('Unclear', { maxMinutes: 20 }), item('Also without')], { players: 4 });
			expect(shelf(result, 'unknown')).toEqual(['Also without', 'Unclear']);
			expect(keys(result)).toEqual(['unknown']);
		});

		it('removes a game whose known limit rules the number out, even without the other limit', () => {
			const result = shelves(
				[
					item('Only up to 3', { maxPlayers: 3, maxMinutes: 20 }),
					item('Only from 5', { minPlayers: 5, maxMinutes: 20 })
				],
				{ players: 4 }
			);
			expect(result).toEqual([]);
		});

		it('otherwise requires both limits: a single fitting limit leads to “Missing details”', () => {
			const result = shelves(
				[
					item('Only up to 6', { maxPlayers: 6, maxMinutes: 20 }),
					item('Only from 2', { minPlayers: 2, maxMinutes: 20 })
				],
				{ players: 4 }
			);
			expect(shelf(result, 'unknown')).toEqual(['Only from 2', 'Only up to 6']);
			expect(keys(result)).toEqual(['unknown']);
		});

		it('ignores the player count if no number of players is chosen', () => {
			const result = shelves([
				item('Too many', { minPlayers: 5, maxPlayers: 8, maxMinutes: 20 }),
				item('None', { maxMinutes: 20 })
			]);
			expect(shelf(result, 'short')).toEqual(['None', 'Too many']);
		});

	});

	describe('time', () => {
		it('with 60 minutes removes a game with 61, keeps 60', () => {
			const result = shelves(
				[item('Exact', { maxMinutes: 60 }), item('Too long', { maxMinutes: 61 })],
				{ minutes: 60 }
			);
			expect(shelf(result, 'medium')).toEqual(['Exact']);
			expect(keys(result)).toEqual(['medium']);
		});

		it('keeps a game without a playing time under “Missing details”', () => {
			const result = shelves([item('Unclear'), item('Long', { maxMinutes: 90 })], { minutes: 60 });
			expect(shelf(result, 'unknown')).toEqual(['Unclear']);
			expect(keys(result)).toEqual(['unknown']);
		});

		it('compares the longest playing time, otherwise the shortest', () => {
			const fits = (over: Partial<Game>, minutes: number) =>
				shelves([item('Game', over)], { minutes }).length === 1;
			expect(fits({ minMinutes: 30, maxMinutes: 90 }, 60)).toBe(false);
			expect(fits({ minMinutes: 30, maxMinutes: 90 }, 90)).toBe(true);
			expect(fits({ minMinutes: 45 }, 30)).toBe(false);
			expect(fits({ minMinutes: 45 }, 45)).toBe(true);
		});
	});

	describe('search and location', () => {
		const titlesIn = (result: ReturnType<typeof shelves>) =>
			result.flatMap((entry) => entry.games.map((game) => game.title));
		const library = () => [
			item('Zug um Zug', { maxMinutes: 60 }),
			item('Azul', { maxMinutes: 30 }),
			item('Flügelschlag', { maxMinutes: 45 }),
			item('Der Herr der Ringe')
		];

		it('finds the search text anywhere in the title, regardless of case', () => {
			expect(titlesIn(shelves(library(), { text: 'UM' }))).toEqual(['Zug um Zug']);
			expect(titlesIn(shelves(library(), { text: 'zug' }))).toEqual(['Zug um Zug']);
			expect(titlesIn(shelves(library(), { text: 'ZUL' }))).toEqual(['Azul']);
			expect(titlesIn(shelves(library(), { text: 'ringe' }))).toEqual(['Der Herr der Ringe']);
		});

		it('compares with textKey: whitespace collapsed, umlauts and Unicode normalised', () => {
			expect(titlesIn(shelves(library(), { text: '  zug   um\tzug ' }))).toEqual(['Zug um Zug']);
			expect(titlesIn(shelves(library(), { text: 'FLÜGEL' }))).toEqual(['Flügelschlag']);
			expect(titlesIn(shelves(library(), { text: 'Flu\u0308gel' }))).toEqual(['Flügelschlag']);
		});

		it('shows everything for an empty or whitespace-only search text', () => {
			expect(titlesIn(shelves(library(), { text: '' }))).toHaveLength(4);
			expect(titlesIn(shelves(library(), { text: '   ' }))).toHaveLength(4);
		});

		it('takes special characters in the search text literally', () => {
			expect(titlesIn(shelves(library(), { text: '%' }))).toEqual([]);
			expect(titlesIn(shelves(library(), { text: '.*' }))).toEqual([]);
		});

		it('puts games that are only similar into one list, best match first, whatever their playing time', () => {
			const games = [
				item('Wingspan: Europe', { maxMinutes: 20 }),
				item('Wingspan', { maxMinutes: 70, minPlayers: 1, maxPlayers: 5 }),
				item('Azul', { maxMinutes: 30 })
			];
			const result = shelves(games, { text: 'Wingpsan' });
			expect(keys(result)).toEqual(['similar']);
			expect(shelf(result, 'similar')).toEqual(['Wingspan', 'Wingspan: Europe']);
			expect(keys(shelves(games, { text: 'wingspan' }))).toEqual(['short', 'long']);
			expect(shelves(games, { text: 'Terraforming' })).toEqual([]);
		});

		it('applies the other filters to similar games and keeps those with missing details', () => {
			const games = [
				item('Wingspan', { locationId: 1, locationIds: [1], minPlayers: 1, maxPlayers: 5, maxMinutes: 70 }),
				item('Wingspan Asia', { locationId: 2, locationIds: [2], minPlayers: 1, maxPlayers: 2, maxMinutes: 45 }),
				item('Wingspan Oceania')
			];
			const found = (f: Partial<ShelfFilter>) => shelf(shelves(games, { text: 'wingpsan', ...f }), 'similar');
			expect(found({ players: 4 })).toEqual(['Wingspan', 'Wingspan Oceania']);
			expect(found({ minutes: 60 })).toEqual(['Wingspan Asia', 'Wingspan Oceania']);
			expect(found({ locationId: 2 })).toEqual(['Wingspan Asia']);
			expect(shelves(games.slice(0, 2), { text: 'wingpsan', players: 6 })).toEqual([]);
		});

		it('does not call a title missing that the other filters hide: no similar ones then', () => {
			const games = [item('Catan', { maxPlayers: 4 }), item('Cartan', { minPlayers: 2, maxPlayers: 6 })];
			expect(shelves(games, { text: 'catan', players: 6 })).toEqual([]);
			expect(shelf(shelves(games, { text: 'cattan', players: 6 }), 'similar')).toEqual(['Cartan']);
		});

		it('with a chosen location shows only its games', () => {
			const games = [
				item('Home 1', { locationId: 1, locationIds: [1], maxMinutes: 20 }),
				item('Cellar', { locationId: 2, locationIds: [2], maxMinutes: 20 }),
				item('Home 2', { locationId: 1, locationIds: [1], maxMinutes: 20 })
			];
			expect(titlesIn(shelves(games, { locationId: 1 }))).toEqual(['Home 1', 'Home 2']);
			expect(titlesIn(shelves(games, { locationId: 2 }))).toEqual(['Cellar']);
			expect(titlesIn(shelves(games, { locationId: null }))).toHaveLength(3);
		});

		it('combines all filters', () => {
			const games = [
				item('Azul', { locationId: 1, locationIds: [1], minPlayers: 2, maxPlayers: 4, maxMinutes: 45 }),
				item('Azul Duell', { locationId: 2, locationIds: [2], minPlayers: 2, maxPlayers: 2, maxMinutes: 30 }),
				item('Azul Summer', { locationId: 1, locationIds: [1], minPlayers: 2, maxPlayers: 4, maxMinutes: 90 }),
				item('Catan', { locationId: 1, locationIds: [1], minPlayers: 2, maxPlayers: 4, maxMinutes: 45 })
			];
			const result = shelves(games, { text: 'azul', players: 4, minutes: 60, locationId: 1 });
			expect(titlesIn(result)).toEqual(['Azul']);
		});
	});

	describe('order by recommendation', () => {
		const order = (result: ReturnType<typeof shelves>, key = 'short') => shelf(result, key);
		const rated = (title: string, bestPlayers: number[], poorPlayers: number[] = [], over: Partial<Game> = {}) =>
			item(title, { minPlayers: 1, maxPlayers: 8, maxMinutes: 20, bestPlayers, poorPlayers, ...over });
		const games = () => [
			rated('Anchor', [], [5]),
			rated('Bridge', []),
			rated('Cafe', [5]),
			rated('Dune', [3], [4]),
			rated('Echo', [5, 6]),
			rated('Fish', [], [4, 5])
		];

		it('with 5 players puts “best with” at the top, “not great with” at the bottom, the rest alphabetically in between', () => {
			expect(order(shelves(games(), { players: 5 }))).toEqual(['Cafe', 'Echo', 'Bridge', 'Dune', 'Anchor', 'Fish']);
		});

		it('only considers the chosen number of players', () => {
			expect(order(shelves(games(), { players: 3 }))).toEqual(['Dune', 'Anchor', 'Bridge', 'Cafe', 'Echo', 'Fish']);
			expect(order(shelves(games(), { players: 4 }))).toEqual(['Anchor', 'Bridge', 'Cafe', 'Echo', 'Dune', 'Fish']);
		});

		it('sorts only alphabetically without a chosen number of players', () => {
			expect(order(shelves(games()))).toEqual(['Anchor', 'Bridge', 'Cafe', 'Dune', 'Echo', 'Fish']);
		});

		it('sorts alphabetically within the groups, umlauts included', () => {
			const list = [
				rated('Zoo', [2]),
				rated('Älter', [2]),
				rated('Azul', [], [2]),
				rated('Ärger', [], [2])
			];
			expect(order(shelves(list, { players: 2 }))).toEqual(['Älter', 'Zoo', 'Ärger', 'Azul']);
		});

		it('applies on every shelf and after filtering', () => {
			const withRange = (title: string, best: number[], poor: number[], minutes: number) =>
				rated(title, best, poor, { minPlayers: 2, maxPlayers: 4, maxMinutes: minutes });
			const result = shelves(
				[
					withRange('Short poor', [], [3], 20),
					withRange('Short best', [3], [], 20),
					withRange('Long poor', [], [3], 90),
					withRange('Long neutral', [], [], 90),
					withRange('Long best', [3], [], 90),
					withRange('Short neutral', [], [], 20)
				],
				{ players: 3 }
			);
			expect(shelf(result, 'short')).toEqual(['Short best', 'Short neutral', 'Short poor']);
			expect(shelf(result, 'long')).toEqual(['Long best', 'Long neutral', 'Long poor']);
		});

		it('also sorts the shelf “Missing details” by recommendation if the player count is unknown', () => {
			const result = shelves(
				[
					item('Zebra', { maxMinutes: 20, poorPlayers: [3] }),
					item('Middle', { maxMinutes: 20 }),
					item('Top', { maxMinutes: 20, bestPlayers: [3] })
				],
				{ players: 3 }
			);
			expect(shelf(result, 'unknown')).toEqual(['Top', 'Middle', 'Zebra']);
		});

		it('rules nothing out because of the lists: only the allowed player count removes games', () => {
			const result = shelves(
				[rated('Fits', [], [4], { minPlayers: 2, maxPlayers: 4 }), rated('Too small', [2], [], { minPlayers: 1, maxPlayers: 2 })],
				{ players: 4 }
			);
			expect(shelf(result, 'short')).toEqual(['Fits']);
		});
	});
});

describe('modules in the browser', () => {
	it.each(['rating', 'shelves'])('%s.ts imports nothing from the server', (name) => {
		const source = readFileSync(new URL(`../../src/lib/games/${name}.ts`, import.meta.url), 'utf8');
		const imports = [...source.matchAll(/^\s*(?:import|export)\b[^;]*?from\s+['"]([^'"]+)['"]/gmu)].map(
			(match) => match[1]
		);
		expect(imports.every((from) => /^#lib\/(?:games|shared|texts)\//u.test(from))).toBe(true);
		expect(source).not.toMatch(/\bnode:|better-sqlite3|#lib\/server/u);
	});
});
