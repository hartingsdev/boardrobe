import { describe, expect, it } from 'vitest';
import { backTo, byMonth, diaryHref, monthGrid, shownPlays } from '#lib/games/diary.js';
import { texts } from '../support/texts';

const url = (path: string) => new URL(path, 'http://app.invalid');

describe('diary', () => {
	it('groups by month and keeps the order', () => {
		const plays = ['2026-12-14', '2026-12-06', '2026-11-29', '2025-12-01'].map((playedOn, id) => ({ id, playedOn }));
		expect(byMonth(plays).map(({ month, plays }) => [texts.formats.month(`${month}-01`), plays.map(({ id }) => id)])).toEqual([
			['December 2026', [0, 1]],
			['November 2026', [2]],
			['December 2025', [3]]
		]);
		expect(byMonth([])).toEqual([]);
	});

	it('knows the month of every group', () => {
		expect(byMonth([{ playedOn: '2026-01-31' }, { playedOn: '2025-12-31' }]).map(({ month }) => month)).toEqual([
			'2026-01',
			'2025-12'
		]);
	});

	it('names weekday, day and month', () => {
		expect(texts.diary.day('2026-12-14')).toBe('Mon, 14 December');
		expect(texts.diary.day('2024-02-29')).toBe('Thu, 29 February');
	});

	it.each([
		['2026-12', 1, 31],
		['2026-06', 0, 30],
		// Starts on a Sunday: six empty places before it.
		['2026-11', 6, 30],
		// February in a leap year, otherwise and at the turn of the century
		['2024-02', 3, 29],
		['2026-02', 6, 28],
		['2100-02', 0, 28]
	])('arranges %s in weeks from Monday: %i empty places, %i days', (month, blanks, days) => {
		const grid = monthGrid(month);
		expect(grid.blanks).toBe(blanks);
		expect(grid.days).toHaveLength(days);
		expect(grid.days[0]).toBe(`${month}-01`);
		expect(grid.days.at(-1)).toBe(`${month}-${days}`);
	});

	it('shows 100 plays or a multiple of that', () => {
		const shown = (query: string) => shownPlays(url(`/diary${query}`));
		expect(shown('')).toBe(100);
		expect(shown('?count=300')).toBe(300);
		for (const wrong of ['-100', '0', '150', 'abc', '1e9', '100.5']) expect(shown(`?count=${wrong}`), wrong).toBe(100);
		expect(diaryHref(100)).toBe('/diary');
		expect(diaryHref(200)).toBe('/diary?count=200');
	});

	it('knows the way back, always within the app', () => {
		expect(backTo(url('/diary/new'))).toBe('/diary');
		expect(backTo(url('/diary/3?count=200'))).toBe('/diary?count=200');
		expect(backTo(url('/diary/new?game=5'))).toBe('/games/5');
		expect(backTo(url('/diary/new?game=5&minutes=60&q=az&x=1'))).toBe('/games/5?q=az&minutes=60');
		for (const evil of ['//evil.example', '5/../../auth/logout', '\\evil', '']) {
			expect(backTo(url(`/diary/new?game=${encodeURIComponent(evil)}`)), evil).toBe('/diary');
		}
	});
});
