import { describe, expect, it } from 'vitest';
import { filterQuery, NO_FILTER, parseFilter } from '#lib/games/filter.js';

const parse = (query: string) => parseFilter(new URLSearchParams(query));

describe('Filter in der Adresse', () => {
	it('übersteht den Weg in die Adresse und zurück', () => {
		const filter = { text: 'Brass & Co', players: 5, minutes: 60, main: true };
		expect(parse(filterQuery(filter))).toEqual(filter);
	});

	it('lässt die Adresse ohne Filter leer', () => {
		expect(filterQuery(NO_FILTER)).toBe('');
		expect(parse('')).toEqual(NO_FILTER);
	});

	it('ist lesbar', () => {
		expect(filterQuery({ ...NO_FILTER, players: 5, minutes: 60 })).toBe('?personen=5&zeit=60');
	});

	it('übergeht, was es nicht zur Auswahl gibt', () => {
		expect(parse('personen=8&zeit=45&ort=mond&x=1')).toEqual(NO_FILTER);
		expect(parse('personen=-1&zeit=abc')).toEqual(NO_FILTER);
	});
});
