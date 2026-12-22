// Searching a list of names by typed text. Pure, for the server and the browser alike.
import { textKey } from '#lib/shared/types.js';

export interface SearchResult<T> {
	/** Exact matches in the order of the list, or the similar ones with the best match first. */
	items: T[];
	/** No name contains the text as typed; `items` only resemble it. */
	onlySimilar: boolean;
}

/**
 * Finds the items whose name contains the text as typed (by `textKey`). Only if there are none does it look
 * for similar names: every typed word has to be found in a word of its own, whatever the accents, the
 * punctuation and the order, and with few typing mistakes (`mistakesAllowed`). An empty text finds everything.
 *
 * Similar never means the same: whether two names are the same is decided by `textKey` alone.
 */
export function search<T>(items: readonly T[], text: string, nameOf: (item: T) => string): SearchResult<T> {
	const key = textKey(text);
	const exact = key ? items.filter((item) => textKey(nameOf(item)).includes(key)) : [...items];
	if (exact.length) return { items: exact, onlySimilar: false };

	const typed = split(text);
	if (!typed.words.length) return { items: [], onlySimilar: false };
	const similar: { item: T; distance: number }[] = [];
	for (const item of items) {
		const distance = distanceTo(typed, split(nameOf(item)));
		if (distance !== null) similar.push({ item, distance });
	}
	similar.sort((a, b) => a.distance - b.distance);
	return { items: similar.map(({ item }) => item), onlySimilar: similar.length > 0 };
}

/** Letters that Unicode does not split into a plain one and an accent. */
const PLAIN: Record<string, string> = {
	ß: 'ss',
	æ: 'ae',
	œ: 'oe',
	ø: 'o',
	ł: 'l',
	đ: 'd',
	ð: 'd',
	þ: 'th',
	ħ: 'h',
	ı: 'i',
	ς: 'σ'
};

interface Words {
	words: string[];
	/** The words with a space in between, and without. */
	spaced: string;
	joined: string;
}

/** The words of a name without accents and punctuation. Letters and digits are separate words: “7wonders” is “7 wonders”. */
function split(name: string): Words {
	const plain = name
		.normalize('NFKD')
		.toLocaleLowerCase('en')
		// Only the accents of European scripts: in others such a mark makes a different letter (が is not か).
		// An apostrophe does not end a word, and neither does what cannot be seen.
		.replace(/[\u0300-\u036f'’‘ʼ`´]|\p{Default_Ignorable_Code_Point}/gu, '')
		.replace(/[ßæœøłđðþħıς]/gu, (letter) => PLAIN[letter])
		.normalize('NFC');
	const words = plain.match(/\p{Nd}+|\p{L}[\p{L}\p{M}]*/gu) ?? [];
	return { words, spaced: words.join(' '), joined: words.join('') };
}

const IS_NUMBER = /^\p{Nd}/u;
/** Mistakes weigh more than the order of the words, and that more than what the name has beyond the text. */
const MISTAKE = 1000;
const OTHER_ORDER = 500;

/** How far a name is from the typed text; `null`: not similar. */
function distanceTo(typed: Words, name: Words): number | null {
	const beyond = Math.min(Math.max(name.joined.length - typed.joined.length, 0), OTHER_ORDER - 1);
	if (name.spaced.includes(typed.spaced) || containsJoined(typed, name)) return beyond;
	const mistakes = matchWords(typed.words, name.words);
	return mistakes === null ? null : mistakes * MISTAKE + OTHER_ORDER + beyond;
}

/**
 * The same letters with other spaces: “loveletter”, “wing span”, “time stories” for “T.I.M.E Stories”. Starts
 * with a word of the name and, for a short text, ends with one: otherwise it would turn up by chance.
 */
function containsJoined(typed: Words, name: Words): boolean {
	let start = 0;
	const ends = new Set<number>();
	for (const word of name.words) ends.add((start += word.length));
	const fits = (from: number) =>
		name.joined.startsWith(typed.joined, from) && (typed.joined.length > 3 || ends.has(from + typed.joined.length));
	return fits(0) || [...ends].some(fits);
}

/** Finds a word of its own in the name for every typed one and adds up the mistakes; `null` if one is left over. */
function matchWords(typed: string[], name: string[]): number | null {
	if (typed.length > name.length) return null;
	const choices: { at: number; mistakes: number }[][] = [];
	for (const [index, word] of typed.entries()) {
		const found = name.flatMap((other, at) => {
			const mistakes = mistakesIn(word, other, index === typed.length - 1);
			return mistakes === null ? [] : [{ at, mistakes }];
		});
		if (!found.length) return null;
		choices.push(found.sort((a, b) => a.mistakes - b.mistakes));
	}

	/** Which typed word has taken a word of the name, and with how many mistakes. */
	const taken = new Map<number, { by: number; mistakes: number }>();
	/** Takes a word of the name; whoever has it already moves to another one if possible. */
	const place = (by: number, tried: Set<number>): boolean =>
		choices[by].some(({ at, mistakes }) => {
			if (tried.has(at)) return false;
			tried.add(at);
			const before = taken.get(at);
			if (before && !place(before.by, tried)) return false;
			taken.set(at, { by, mistakes });
			return true;
		});
	if (!typed.every((_, by) => place(by, new Set()))) return null;
	return [...taken.values()].reduce((sum, { mistakes }) => sum + mistakes, 0);
}

/** A short word with a mistake would be another word. */
const mistakesAllowed = (letters: number) => (letters < 4 ? 0 : letters < 8 ? 1 : 2);

/** The mistakes in a typed word if it stands for this word of the name, whole or as far as it is typed; `null` if not. */
function mistakesIn(typed: string, word: string, last: boolean): number | null {
	// Another number is another game. Only the number at the end may still be being typed.
	if (IS_NUMBER.test(typed)) return typed === word || (last && word.startsWith(typed)) ? 0 : null;
	if (word.startsWith(typed)) return 0;
	if (IS_NUMBER.test(word) || typed.length < 4) return null;
	// The second half of a compound: “schlag” in “Flügelschlag”.
	if (word.includes(typed)) return 0;

	const letters = [...typed];
	const allowed = mistakesAllowed(letters.length);
	if (allowed === 0) return null;
	// With four letters, a mistake in a beginning would leave three: too little to tell words apart.
	const beginning = letters.length > 4;
	const others = [...word].slice(0, letters.length + allowed + 1);
	if (others.length < letters.length - allowed || (!beginning && others.length > letters.length + allowed)) return null;
	const mistakes = editDistance(letters, others, beginning, allowed);
	return mistakes <= allowed ? mistakes : null;
}

/**
 * Letters left out, added, wrong or swapped with their neighbour (optimal string alignment). `beginning`: the
 * distance to whichever beginning of `b` is closest. Gives up with `Infinity` once it is more than `allowed`.
 */
function editDistance(a: string[], b: string[], beginning: boolean, allowed: number): number {
	let earlier: number[] = [];
	let previous = Array.from({ length: b.length + 1 }, (_, j) => j);
	for (let i = 1; i <= a.length; i++) {
		const row = [i];
		for (let j = 1; j <= b.length; j++) {
			let least = Math.min(previous[j] + 1, row[j - 1] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
			if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) least = Math.min(least, earlier[j - 2] + 1);
			row.push(least);
		}
		// Two rows, because a swap reaches back over one.
		if (Math.min(...row) > allowed && Math.min(...previous) > allowed) return Infinity;
		earlier = previous;
		previous = row;
	}
	return beginning ? Math.min(...previous) : previous[b.length];
}
