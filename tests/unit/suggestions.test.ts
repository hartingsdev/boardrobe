import { describe, expect, it } from 'vitest';
import { adopt, suggest } from '#lib/ui/suggestions.js';

const options = ['Card game', 'Family', 'Trading', 'Würfel'];

describe('suggest', () => {
	it('shows everything that is not chosen yet for an empty text, and offers nothing new', () => {
		expect(suggest(options, ['family'], ' ')).toEqual({ matches: ['Card game', 'Trading', 'Würfel'], create: null });
	});

	it('finds parts regardless of case, beginnings first', () => {
		expect(suggest(options, [], 'tr').matches).toEqual(['Trading']);
		expect(suggest(['Big game', 'Game night', 'game'], [], 'GAME').matches).toEqual(['game', 'Game night', 'Big game']);
		expect(suggest(options, [], 'WÜR')).toEqual({ matches: ['Würfel'], create: 'WÜR' });
	});

	it('offers to create only what is neither there nor chosen', () => {
		expect(suggest(options, [], '  Tile   laying ').create).toBe('Tile laying');
		expect(suggest(options, [], 'FAMILY').create).toBeNull();
		expect(suggest(options, ['Puzzle'], 'puzzle')).toEqual({ matches: [], create: null });
	});
});

it('adopt takes each entry once, in the spelling of the options', () => {
	expect(adopt(options, ['Puzzle'], ['FAMILY', ' ', 'puzzle', ' New  one ', 'family'])).toEqual(['Puzzle', 'Family', 'New one']);
});
