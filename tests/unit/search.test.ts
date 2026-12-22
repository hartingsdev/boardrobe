import { describe, expect, it } from 'vitest';
import { search } from '#lib/shared/search.js';
import { textKey } from '#lib/shared/types.js';

const LIBRARY = [
	'Wingspan',
	'Orléans',
	'Ticket to Ride: Europe',
	'Azul',
	'Uno',
	'Catan',
	'Carcassonne',
	'Love Letter',
	'7 Wonders',
	'Pandemic Legacy: Season 2',
	'Flügelschlag',
	'T.I.M.E Stories',
	'Krieg der Knöpfe'
];
const find = (text: string, titles: string[] = LIBRARY) => search(titles, text, (title) => title);
/** The titles that are only similar; fails if they count as an exact match. */
const similar = (text: string, titles?: string[]) => {
	const { items, onlySimilar } = find(text, titles);
	expect(onlySimilar, text).toBe(items.length > 0);
	return items;
};
const exact = (text: string, titles?: string[]) => {
	const { items, onlySimilar } = find(text, titles);
	expect(onlySimilar, text).toBe(false);
	return items;
};

describe('search', () => {
	it('finds every example of the issue', () => {
		expect(similar('Wingpsan')).toEqual(['Wingspan']);
		expect(similar('Orleans')).toEqual(['Orléans']);
		expect(similar('Ticket to Ride Europe')).toEqual(['Ticket to Ride: Europe']);
		expect(similar('ride europe ticket')).toEqual(['Ticket to Ride: Europe']);
	});

	it('keeps exact matches in their order and leaves similar ones out', () => {
		expect(exact('AZUL', ['Azul Duell', 'Azur', 'Azul', 'Azzul'])).toEqual(['Azul Duell', 'Azul']);
		expect(exact('zul')).toEqual(['Azul']);
		expect(exact('  love   letter ')).toEqual(['Love Letter']);
		expect(exact('orle', ['Orléans', 'Orlean'])).toEqual(['Orlean']);
	});

	it('returns everything without a text', () => {
		for (const text of ['', '   ', '\t\n']) expect(exact(text)).toEqual(LIBRARY);
	});

	it('takes punctuation alone literally and finds nothing similar', () => {
		expect(exact(':')).toEqual(['Ticket to Ride: Europe', 'Pandemic Legacy: Season 2']);
		for (const text of ['?', '%', '.*', '\\', '–', '🎲', '\u0301', '\u200b']) expect(find(text), text).toEqual({ items: [], onlySimilar: false });
	});

	it('ignores accents, special letters and ligatures in both directions', () => {
		expect(similar('flugelschlag')).toEqual(['Flügelschlag']);
		expect(similar('Fluegelschlag')).toEqual(['Flügelschlag']);
		expect(similar('Azúl')).toEqual(['Azul']);
		expect(similar('strasse', ['Große Straße'])).toEqual(['Große Straße']);
		expect(similar('große', ['Grosse Strasse'])).toEqual(['Grosse Strasse']);
		expect(similar('aeon', ['Æon’s End'])).toEqual(['Æon’s End']);
		expect(similar('smorrebrod', ['Smørrebrød'])).toEqual(['Smørrebrød']);
		expect(similar('lodz', ['Łódź'])).toEqual(['Łódź']);
		// textKey resolves this ligature already, so it is exact as before.
		expect(exact('office', ['O\ufb03ce'])).toEqual(['O\ufb03ce']);
		// Inside a word too, where the text as typed would be found.
		expect(similar('bucher', ['Kochbücher'])).toEqual(['Kochbücher']);
	});

	it('ignores punctuation, also inside a word, and missing or extra spaces', () => {
		expect(similar('time stories')).toEqual(['T.I.M.E Stories']);
		expect(similar('xwing', ['X-Wing'])).toEqual(['X-Wing']);
		expect(similar('dont stop', ['Don’t Stop!'])).toEqual(['Don’t Stop!']);
		expect(similar("don't", ['Don’t Stop!'])).toEqual(['Don’t Stop!']);
		expect(similar('loveletter')).toEqual(['Love Letter']);
		expect(similar('wing span')).toEqual(['Wingspan']);
		expect(similar('7wonders')).toEqual(['7 Wonders']);
	});

	it('allows no typing mistake up to 3 letters, one from 4 and two from 8', () => {
		expect(similar('unp')).toEqual([]);
		expect(similar('unu')).toEqual([]);
		expect(similar('azl')).toEqual([]);
		// Left out, added, wrong and swapped letters each count as one.
		for (const text of ['azuul', 'azur', 'auzl', 'aul']) expect(similar(text), text).toEqual(text.length > 3 ? ['Azul'] : []);
		expect(similar('catn')).toEqual(['Catan']);
		expect(similar('ctaan')).toEqual(['Catan']);
		expect(similar('cxtxn')).toEqual([]);
		expect(similar('wignpsan')).toEqual(['Wingspan']);
		expect(similar('wxngxpxn')).toEqual([]);
		expect(similar('carcasone')).toEqual(['Carcassonne']);
	});

	it('counts mistakes for each word and needs every word', () => {
		expect(similar('tikcet europ')).toEqual(['Ticket to Ride: Europe']);
		expect(similar('ticket asia')).toEqual([]);
		// One word of the title cannot stand for two typed ones.
		expect(similar('catan catann')).toEqual([]);
		// Whichever is looked at first, both find a word of their own.
		expect(similar('bird bind', ['Bard Bird'])).toEqual(['Bard Bird']);
	});

	it('finds words that are still being typed, also with a mistake', () => {
		expect(exact('wingsp')).toEqual(['Wingspan']);
		expect(similar('wingps')).toEqual(['Wingspan']);
		expect(similar('carcaso')).toEqual(['Carcassonne']);
		expect(similar('eur tick')).toEqual(['Ticket to Ride: Europe']);
		// Too little to tell a beginning with a mistake from another word.
		expect(similar('wine')).toEqual([]);
	});

	it('never takes one number for another', () => {
		const seasons = ['Pandemic Legacy: Season 1', 'Pandemic Legacy: Season 2', 'Pandemic Legacy: Season 12'];
		expect(similar('season 2 pandemic', seasons)).toEqual(['Pandemic Legacy: Season 2']);
		expect(similar('pandemic season 3', seasons)).toEqual([]);
		expect(similar('1831', ['1830', '18 30'])).toEqual([]);
		expect(similar('catan3', ['Catan 2'])).toEqual([]);
		expect(similar('catam 2', ['Catan 2', 'Catan 3'])).toEqual(['Catan 2']);
	});

	it('compares titles in other scripts', () => {
		expect(exact('カタン', ['カタン', 'Catan'])).toEqual(['カタン']);
		expect(similar('カルカソンス', ['カルカソンヌ'])).toEqual(['カルカソンヌ']);
		// A voiced kana is a different letter, not one with an accent.
		expect(similar('かき', ['がき'])).toEqual([]);
		expect(similar('каркасон', ['Каркассон'])).toEqual(['Каркассон']);
		expect(similar('三国', ['三体'])).toEqual([]);
		expect(similar('हिंदी', ['हद'])).toEqual([]);
	});

	it('puts the best match first', () => {
		expect(similar('wingpsan', ['Wingspan: European Expansion', 'Wingspin', 'Wingspan'])).toEqual([
			'Wingspan',
			'Wingspan: European Expansion',
			'Wingspin'
		]);
		// Without a mistake comes before with one, in the typed order before another one.
		expect(similar('orleans', ['Orleens', 'Orléans'])).toEqual(['Orléans', 'Orleens']);
		expect(similar('ride europe', ['Europe: Ride', 'Ride: Europe'])).toEqual(['Ride: Europe', 'Europe: Ride']);
	});

	it('finds nothing for a text that resembles no title', () => {
		for (const text of ['Terraforming', 'xyz', 'no such game', 'Everdell', 'Splendor', 'Risk']) expect(find(text), text).toEqual({ items: [], onlySimilar: false });
	});

	it('copes with very long texts', () => {
		const start = performance.now();
		for (const text of ['a'.repeat(100_000), 'a '.repeat(50_000), `wingspan ${'x'.repeat(5_000)}`]) expect(similar(text)).toEqual([]);
		expect(similar('ab '.repeat(66), [`${'ab-'.repeat(66)}`])).toHaveLength(1);
		expect(performance.now() - start).toBeLessThan(2_000);
	});

	it('takes any kind of item and leaves the list as it is', () => {
		const people = [{ n: 'Zoë' }, { n: 'Zoe B' }, { n: 'Ann' }];
		const before = [...people];
		expect(search(people, 'zoë', ({ n }) => n).items).toEqual([people[0]]);
		expect(search(people, 'zöe', ({ n }) => n)).toEqual({ items: [people[0], people[1]], onlySimilar: true });
		expect(people).toEqual(before);
	});

	it('leaves alone what counts as the same name', () => {
		expect(textKey('Orléans')).not.toBe(textKey('Orleans'));
		expect(textKey('Ticket to Ride: Europe')).not.toBe(textKey('Ticket to Ride Europe'));
	});
});
