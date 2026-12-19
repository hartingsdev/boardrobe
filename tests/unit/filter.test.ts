import { describe, expect, it } from 'vitest';
import { filterQuery, NO_FILTER, parseFilter } from '#lib/games/filter.js';

const parse = (query: string) => parseFilter(new URLSearchParams(query));

describe('filters in the address', () => {
	it('survives the way into the address and back', () => {
		const filter = { text: 'Brass & Co', players: 5, minutes: 60, main: true };
		expect(parse(filterQuery(filter))).toEqual(filter);
	});

	it('leaves the address empty without filters', () => {
		expect(filterQuery(NO_FILTER)).toBe('');
		expect(parse('')).toEqual(NO_FILTER);
	});

	it('is readable', () => {
		expect(filterQuery({ ...NO_FILTER, players: 5, minutes: 60 })).toBe('?players=5&minutes=60');
	});

	it('ignores what is not on offer', () => {
		expect(parse('players=8&minutes=45&location=moon&x=1')).toEqual(NO_FILTER);
		expect(parse('players=-1&minutes=abc')).toEqual(NO_FILTER);
	});
});
