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

	it('looks for similar titles only if the text could be a title', () => {
		const title = `É${'x'.repeat(199)}`;
		expect(similar(`e${'x'.repeat(199)}`, [title])).toEqual([title]);
		expect(similar(`e${'x'.repeat(199)}!`, [title])).toEqual([]);
		// Spaces around it are not part of it.
		expect(similar(` e${'x'.repeat(199)} `, [title])).toEqual([title]);
		// What contains the text is found whatever its length.
		expect(exact('x'.repeat(300), ['x'.repeat(400)])).toHaveLength(1);
		const start = performance.now();
		expect(similar('x'.repeat(490_000), Array.from({ length: 1000 }, (_, n) => `Wingspan Expansion ${n} Ticket Europe`))).toEqual([]);
		// Took ten seconds before.
		expect(performance.now() - start).toBeLessThan(2_000);
	});

	it('matches up to 16 words in any order, more only as they stand in the title', () => {
		const words = [...'abcdefghijklmnopq'].map((letter) => letter.repeat(4));
		const title = [words.join(': ')];
		const turned = [...words].reverse();
		expect(similar(turned.slice(0, 16).join(' '), title)).toEqual(title);
		expect(similar(turned.join(' '), title)).toEqual([]);
		expect(similar(words.join(' '), title)).toEqual(title);
	});

	it('takes “&”, “and” and “und” for the same', () => {
		for (const [text, title] of [
			['heaven and ale', 'Heaven & Ale'],
			['heaven und ale', 'Heaven & Ale'],
			['ale and heaven', 'Heaven & Ale'],
			['euphrat und tigris', 'Euphrat & Tigris'],
			['euphrat and tigris', 'Euphrat und Tigris'],
			['dungeons and dragons', 'Dungeons & Dragons'],
			['dungeons & dragons', 'Dungeons and Dragons'],
			['Dungeons&Dragons', 'Dungeons und Dragons'],
			['dungeosn and dragons', 'Dungeons & Dragons'],
			// Still being typed.
			['heaven an', 'Heaven & Ale'],
			['euphrat un', 'Euphrat & Tigris'],
			// Left out, as with other punctuation.
			['heaven ale', 'Heaven & Ale']
		]) expect(similar(text, [title]), text).toEqual([title]);

		// Half a word alone, or before others, is not “and”.
		for (const text of ['an', 'un', 'u', 'an heaven', 'heaven an ele']) expect(similar(text, ['Heeven & Eile', 'Heaven & Ele']), text).toEqual([]);
		// It has to be there.
		expect(similar('heaven and ale', ['Heaven: Ale'])).toEqual([]);
		// Other words that begin or end like it stay what they are.
		expect(exact('and', ['Andor', 'Heaven & Ale'])).toEqual(['Andor']);
		expect(similar('und', ['Hände', 'Heaven & Ale'])).toEqual(['Heaven & Ale']);
		expect(similar('&', ['Island', 'Andor', 'Heaven and Ale'])).toEqual(['Heaven and Ale']);
		expect(similar('legende and', ['Die Legenden von Andor'])).toEqual(['Die Legenden von Andor']);
	});

	it('finds a title with “and” when a space is missing beside it', () => {
		for (const [text, title] of [
			['Mausund Mystik', 'Maus und Mystik'],
			['Maus undMystik', 'Maus und Mystik'],
			['Carcassonne Jägerund Sammler', 'Carcassonne: Jäger und Sammler'],
			['dungeonsanddragons', 'Dungeons and Dragons'],
			['Dungeons andDragons', 'Dungeons and Dragons'],
			['swordandsorcery', 'Sword and Sorcery'],
			['HändeundFüße', 'Hände und Füße'],
			// One of several, and the rest as it should be.
			['Krieg undFrieden und Liebe', 'Krieg und Frieden und Liebe'],
			// The sign stands for the word, or is left out.
			['swordandsorcery', 'Sword & Sorcery'],
			['euphratundtigris', 'Euphrat & Tigris'],
			['swordsorcery', 'Sword & Sorcery'],
			['dd', 'D&D'],
			['d&d', 'D and D']
		]) expect(similar(text, [title]), text).toEqual([title]);
		// Not the beginning of a word that starts with it.
		expect(similar('andor', ['Heaven & Orléans', 'Heaven and Orléans'])).toEqual([]);
		expect(similar('under', ['Himmel und Erde'])).toEqual([]);
		expect(similar('78', ['7 & 8'])).toEqual([]);
	});

	it('limits the length of the text before anything else', () => {
		// Accents typed as characters of their own make a text longer than its title.
		const title = 'é\u0323'.normalize('NFC').repeat(100);
		expect(exact(title.normalize('NFD'), [title])).toEqual([title]);
		expect(exact('  \n'.repeat(5_000), LIBRARY)).toEqual(LIBRARY);
		expect(exact(`${' '.repeat(5_000)}azul${' '.repeat(5_000)}`)).toEqual(['Azul']);
		expect(find('x'.repeat(4_001), ['x'.repeat(5_000)])).toEqual({ items: [], onlySimilar: false });
		expect(find('x'.repeat(4_000), ['x'.repeat(5_000)]).items).toHaveLength(1);
	});

	it('does not put numbers together or take them apart', () => {
		expect(similar('pandemic season 12', ['Pandemic: Season 1 2'])).toEqual([]);
		expect(similar('catan 1 0', ['Catan 10', 'Catan: 10'])).toEqual([]);
		expect(similar('catan 1 0', ['Catan: 1.0'])).toEqual(['Catan: 1.0']);
		expect(similar('2 wonders', ['12: Wonders', '2: Wonders'])).toEqual(['2: Wonders']);
	});

	it('takes only the number at the end for half typed', () => {
		expect(similar('catan 2', ['Catan: 20'])).toEqual(['Catan: 20']);
		expect(similar('2 catan', ['Catan: 20'])).toEqual([]);
	});

	it('joins words only from the start of a word, and up to 3 letters only whole words', () => {
		expect(similar('loveletter', ['Glove Letter'])).toEqual([]);
		expect(similar('loveletter', ['My Love Letter'])).toEqual(['My Love Letter']);
		expect(similar('uno', ['Un Oeuf'])).toEqual([]);
		expect(similar('igo', ['I Go!'])).toEqual(['I Go!']);
	});

	it('allows the second mistake from 8 letters, not from 7', () => {
		expect(similar('abxlxne', ['Abalone'])).toEqual([]);
		expect(similar('abxlone', ['Abalone'])).toEqual(['Abalone']);
		expect(similar('domxnxon', ['Dominion'])).toEqual(['Dominion']);
	});

	it('puts the title first that has less beyond the text, with a mistake and without', () => {
		expect(similar('orleans', ['Orléans: Trade & Intrigue', 'Orléans: Invasion', 'Orléans'])).toEqual([
			'Orléans',
			'Orléans: Invasion',
			'Orléans: Trade & Intrigue'
		]);
		expect(similar('orlaens', ['Orleans Invasion', 'Orleans'])).toEqual(['Orleans', 'Orleans Invasion']);
		expect(similar('europe ride', ['Ride through Europe', 'Ride: Europe'])).toEqual(['Ride: Europe', 'Ride through Europe']);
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
