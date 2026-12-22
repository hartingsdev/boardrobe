import { describe, expect, it, vi } from 'vitest';
import { adopt, sameText, suggest } from '#lib/ui/suggestions.js';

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

describe('an entry longer than any can be', () => {
	it('is compared as it is, without normalising it', () => {
		const long = 'X'.repeat(1_001);
		const normalize = vi.spyOn(String.prototype, 'normalize');
		expect(sameText(long, long.toLowerCase())).toBe(true);
		expect(suggest(['Solo'], [long], 'so')).toEqual({ matches: ['Solo'], create: 'so' });
		expect(suggest(['Solo'], [], long)).toEqual({ matches: [], create: long });
		const longest = Math.max(0, ...normalize.mock.contexts.map((text) => String(text).length));
		normalize.mockRestore();
		expect(longest).toBeLessThanOrEqual(1_000);
	});

	it('leaves entries with accents of their own alone', () => {
		expect(sameText('É\u0323'.normalize('NFD').repeat(100), 'é\u0323'.normalize('NFC').repeat(100))).toBe(true);
	});
});
