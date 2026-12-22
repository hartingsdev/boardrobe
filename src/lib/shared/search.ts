// Searching a list of names by typed text. Pure, for the server and the browser alike.
import { TITLE_MAX, searchKey, textKey } from '#lib/shared/types.js';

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
 * A text too long for a title resembles none, so it is not even compared.
 *
 * Similar never means the same: whether two names are the same is decided by `textKey` alone.
 */
export function search<T>(items: readonly T[], text: string, nameOf: (item: T) => string): SearchResult<T> {
	const key = searchKey(text);
	if (key === null) return { items: [], onlySimilar: false };
	const exact = key ? items.filter((item) => textKey(nameOf(item)).includes(key)) : [...items];
	if (exact.length) return { items: exact, onlySimilar: false };

	if (key.length > TITLE_MAX) return { items: [], onlySimilar: false };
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

interface Word {
	text: string;
	isNumber: boolean;
	/** The word says “and”. */
	isAnd: boolean;
	/** `lettersOf` fills these in once they are needed. */
	letters?: string[];
	/** A bit for each letter that occurs (several letters share one): tells most words apart without comparing them. */
	mask: number;
}

interface Words {
	words: Word[];
	/** The words with a space in between, “and” always as “&”. */
	spaced: string;
	/** The same without the spaces, first with “&”, then with the other ways to write it. */
	joined: Joined[];
}

interface Joined {
	/** The words without the spaces, except between two numbers: “1 2” is not “12”. */
	text: string;
	/** Where a match may start: at the words, but not at an “and” that is spelled out (“andor” is not in “… and Orléans”). */
	starts: number[];
	/** Where a word ends. */
	ends: number[];
}

const ENDS_IN_NUMBER = /\p{Nd}$/u;
const IS_NUMBER = /^\p{Nd}/u;
/** All of them say “and”. */
const AND = ['&', 'and', 'und'];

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
	const words = (plain.match(/\p{Nd}+|\p{L}[\p{L}\p{M}]*|&/gu) ?? []).map(
		(text): Word => ({ text, isNumber: IS_NUMBER.test(text), isAnd: AND.includes(text), mask: 0 })
	);
	const joined = [join(words, '&')];
	// As written, spelled out in either language, or left out: “dd” for “D&D”.
	if (words.some(({ isAnd }) => isAnd)) joined.push(join(words), join(words, 'and'), join(words, 'und'), join(words, ''));
	return { words, spaced: words.map(({ text, isAnd }) => (isAnd ? '&' : text)).join(' '), joined };
}

/** `and`: what every “and” becomes; without it, each stays as it is written. */
function join(words: Word[], and?: string): Joined {
	const joined: Joined = { text: '', starts: [], ends: [] };
	for (const { text, isNumber, isAnd } of words) {
		if (isNumber && ENDS_IN_NUMBER.test(joined.text)) joined.text += ' ';
		if (!isAnd || and === '&') joined.starts.push(joined.text.length);
		joined.text += isAnd ? (and ?? text) : text;
		joined.ends.push(joined.text.length);
	}
	return joined;
}

/** Mistakes weigh more than the order of the words, and that more than what the name has beyond the text. */
const MISTAKE = 1000;
const OTHER_ORDER = 500;

/** How far a name is from the typed text; `null`: not similar. */
function distanceTo(typed: Words, name: Words): number | null {
	const beyond = Math.min(Math.max(name.joined[0].text.length - typed.joined[0].text.length, 0), OTHER_ORDER - 1);
	// A number does not start in the middle of another one: “2 wonders” is not in “12 wonders”.
	const contained = typed.words[0].isNumber
		? ` ${name.spaced}`.includes(` ${typed.spaced}`)
		: name.spaced.includes(typed.spaced);
	if (contained || containsJoined(typed, name)) return beyond;
	const mistakes = matchWords(typed.words, name.words);
	return mistakes === null ? null : mistakes * MISTAKE + OTHER_ORDER + beyond;
}

/**
 * The same letters with other spaces: “loveletter”, “wing span”, “time stories” for “T.I.M.E Stories”. Starts
 * with a word of the name and, for a short text, ends with one: otherwise it would turn up by chance.
 */
function containsJoined(typed: Words, name: Words): boolean {
	// Of what was typed only the first two, with “&” and as written: a typed “and” has to be in the name.
	return typed.joined.slice(0, 2).some(({ text }) =>
		name.joined.some(({ text: whole, starts, ends }) =>
			starts.some((from) => whole.startsWith(text, from) && (text.length > 3 || ends.includes(from + text.length)))
		)
	);
}

/** Matching the words one by one takes long for many of them, and nobody types more from memory. */
const MAX_WORDS = 16;

/** Finds a word of its own in the name for every typed one and adds up the mistakes; `null` if one is left over. */
function matchWords(typed: Word[], name: Word[]): number | null {
	if (typed.length > name.length || typed.length > MAX_WORDS) return null;
	const choices: { at: number; mistakes: number }[][] = [];
	for (const [index, word] of typed.entries()) {
		const found: { at: number; mistakes: number }[] = [];
		for (let at = 0; at < name.length; at++) {
			const mistakes = mistakesIn(word, name[at], index === typed.length - 1, index > 0);
			if (mistakes !== null) found.push({ at, mistakes });
		}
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

/** The letters of a word (not the UTF-16 units), kept for the next comparison. */
function lettersOf(word: Word): string[] {
	if (word.letters) return word.letters;
	word.letters = [...word.text];
	for (const letter of word.letters) word.mask |= 1 << (letter.codePointAt(0)! & 31);
	return word.letters;
}

/** Are more than `count` letters of one word missing in the other? Each of them is a mistake. */
function missesMore(typed: Word, word: Word, count: number): boolean {
	let missing = typed.mask & ~word.mask;
	for (; missing && count > 0; count--) missing &= missing - 1;
	return missing !== 0;
}

/** The mistakes in a typed word if it stands for this word of the name, whole or as far as it is typed; `null` if not. */
function mistakesIn(typed: Word, word: Word, last: boolean, further: boolean): number | null {
	if (word.isAnd) {
		if (typed.isAnd) return 0;
		// Half an “and” only counts where one belongs: at the end, after something else.
		if (last && further && AND.some((and) => and.startsWith(typed.text))) return 0;
	}
	// Another number is another game. Only the number at the end may still be being typed.
	if (typed.isNumber) return typed.text === word.text || (last && word.text.startsWith(typed.text)) ? 0 : null;
	if (word.text.startsWith(typed.text)) return 0;
	if (word.isNumber || typed.text.length < 4) return null;
	// The second half of a compound: “schlag” in “Flügelschlag”.
	if (word.text.includes(typed.text)) return 0;

	const letters = lettersOf(typed);
	const allowed = mistakesAllowed(letters.length);
	if (allowed === 0) return null;
	const others = lettersOf(word);
	// With four letters, a mistake in a beginning would leave three: too little to tell words apart.
	const beginning = letters.length > 4;
	if (others.length < letters.length - allowed || (!beginning && others.length > letters.length + allowed)) return null;
	if (missesMore(typed, word, allowed)) return null;
	const mistakes = editDistance(letters, others, beginning, allowed);
	return mistakes <= allowed ? mistakes : null;
}

/** More than any number of mistakes that is allowed. */
const FAR = 100;

/**
 * Letters left out, added, wrong or swapped with their neighbour (optimal string alignment). `beginning`: the
 * distance to whichever beginning of `b` is closest. Gives up with `FAR` once it is more than `allowed`.
 */
function editDistance(a: string[], b: string[], beginning: boolean, allowed: number): number {
	// Further from the diagonal, more letters are left out or added than allowed; so only a narrow band counts.
	const width = Math.min(b.length, a.length + allowed);
	let earlier = new Array<number>(width + 1).fill(FAR);
	let previous = new Array<number>(width + 1).fill(FAR);
	let row = new Array<number>(width + 1).fill(FAR);
	for (let j = 0; j <= Math.min(width, allowed); j++) previous[j] = j;
	let leastBefore = 0;
	for (let i = 1; i <= a.length; i++) {
		const from = Math.max(1, i - allowed);
		const to = Math.min(width, i + allowed);
		// The rows are used again: whatever lies beside the band must not be left from an earlier one.
		row[from - 1] = from === 1 && i <= allowed ? i : FAR;
		let leastHere = row[from - 1];
		for (let j = from; j <= to; j++) {
			let least = Math.min(previous[j] + 1, row[j - 1] + 1, previous[j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
			if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) least = Math.min(least, earlier[j - 2] + 1);
			row[j] = least;
			if (least < leastHere) leastHere = least;
		}
		if (to < width) row[to + 1] = FAR;
		// Two rows, because a swap reaches back over one.
		if (leastHere > allowed && leastBefore > allowed) return FAR;
		leastBefore = leastHere;
		[earlier, previous, row] = [previous, row, earlier];
	}
	if (!beginning) return width < b.length ? FAR : previous[b.length];
	let least = FAR;
	for (let j = Math.max(0, a.length - allowed); j <= width; j++) least = Math.min(least, previous[j]);
	return least;
}
