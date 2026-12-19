import { describe, expect, it } from 'vitest';
import { backTo, byMonth, diaryHref, longDay, monthGrid, shownPlays } from '#lib/games/diary.js';

const url = (path: string) => new URL(path, 'http://app.invalid');

describe('Tagebuch', () => {
	it('gliedert nach Monat und behält die Reihenfolge', () => {
		const plays = ['2026-12-14', '2026-12-06', '2026-11-29', '2025-12-01'].map((playedOn, id) => ({ id, playedOn }));
		expect(byMonth(plays).map(({ title, plays }) => [title, plays.map(({ id }) => id)])).toEqual([
			['Dezember 2026', [0, 1]],
			['November 2026', [2]],
			['Dezember 2025', [3]]
		]);
		expect(byMonth([])).toEqual([]);
	});

	it('kennt zu jeder Gruppe den Monat', () => {
		expect(byMonth([{ playedOn: '2026-01-31' }, { playedOn: '2025-12-31' }]).map(({ month }) => month)).toEqual([
			'2026-01',
			'2025-12'
		]);
	});

	it('nennt Wochentag, Tag und Monat', () => {
		expect(longDay('2026-12-14')).toBe('Mo, 14. Dezember');
		expect(longDay('2024-02-29')).toBe('Do, 29. Februar');
	});

	it.each([
		['2026-12', 1, 31],
		['2026-06', 0, 30],
		// Beginnt am Sonntag: sechs leere Plätze davor.
		['2026-11', 6, 30],
		// Februar im Schaltjahr, sonst und zum Jahrhundert
		['2024-02', 3, 29],
		['2026-02', 6, 28],
		['2100-02', 0, 28]
	])('ordnet %s in Wochen ab Montag: %i leere Plätze, %i Tage', (month, blanks, days) => {
		const grid = monthGrid(month);
		expect(grid.blanks).toBe(blanks);
		expect(grid.days).toHaveLength(days);
		expect(grid.days[0]).toBe(`${month}-01`);
		expect(grid.days.at(-1)).toBe(`${month}-${days}`);
	});

	it('zeigt 100 Partien oder ein Vielfaches davon', () => {
		const shown = (query: string) => shownPlays(url(`/tagebuch${query}`));
		expect(shown('')).toBe(100);
		expect(shown('?anzahl=300')).toBe(300);
		for (const wrong of ['-100', '0', '150', 'abc', '1e9', '100.5']) expect(shown(`?anzahl=${wrong}`), wrong).toBe(100);
		expect(diaryHref(100)).toBe('/tagebuch');
		expect(diaryHref(200)).toBe('/tagebuch?anzahl=200');
	});

	it('kennt den Weg zurück, immer innerhalb der App', () => {
		expect(backTo(url('/tagebuch/neu'))).toBe('/tagebuch');
		expect(backTo(url('/tagebuch/3?anzahl=200'))).toBe('/tagebuch?anzahl=200');
		expect(backTo(url('/tagebuch/neu?spiel=5'))).toBe('/spiele/5');
		expect(backTo(url('/tagebuch/neu?spiel=5&zeit=60&q=az&x=1'))).toBe('/spiele/5?q=az&zeit=60');
		for (const evil of ['//evil.example', '5/../../auth/logout', '\\evil', '']) {
			expect(backTo(url(`/tagebuch/neu?spiel=${encodeURIComponent(evil)}`)), evil).toBe('/tagebuch');
		}
	});
});
