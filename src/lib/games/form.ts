// Translates between the form for games and `GameInput`. Also runs in the browser.
import { PALETTES } from '#lib/games/poster.js';
import type { PosterSource } from '#lib/shared/poster-source.js';
import { key } from '#lib/ui/suggestions.js';
import {
	complexityOf,
	ESTIMABLE,
	MOTIFS,
	type Complexity,
	type Estimable,
	type Feel,
	type Game,
	type GameInput,
	type Mode,
	type MotifName
} from '#lib/shared/types.js';
import type { Texts } from '#lib/texts/index.js';

/**
 * The fields of the form as they are in the browser: text, and for lists to choose from what is chosen.
 */
export interface GameFormValues {
	title: string;
	locationIds: number[];
	minPlayers: string;
	maxPlayers: string;
	bestPlayers: number[];
	poorPlayers: number[];
	minMinutes: string;
	maxMinutes: string;
	complexity: string;
	weight: string;
	categories: string[];
	tags: string[];
	mode: string;
	feel: string[];
	setupMinutes: string;
	explainMinutes: string;
	/** Names of players; they are unique in an account. */
	explainers: string[];
	description: string;
	edition: string;
	year: string;
	minAge: string;
	bggRating: string;
	bggUrl: string;
	rulesUrl: string;
	note: string;
	color: string;
	motif: string;
	playedBefore: string;
}

const EMPTY: GameFormValues = {
	title: '',
	locationIds: [],
	minPlayers: '',
	maxPlayers: '',
	bestPlayers: [],
	poorPlayers: [],
	minMinutes: '',
	maxMinutes: '',
	complexity: '',
	weight: '',
	categories: [],
	tags: [],
	mode: '',
	feel: [],
	setupMinutes: '',
	explainMinutes: '',
	explainers: [],
	description: '',
	edition: '',
	year: '',
	minAge: '',
	bggRating: '',
	bggUrl: '',
	rulesUrl: '',
	note: '',
	color: '',
	motif: '',
	playedBefore: ''
};

const optional = (value: string | number | null): string => (value === null ? '' : String(value));

/** The motifs to choose from, sorted by their label. */
export const motifChoices = (t: Texts) =>
	MOTIFS.map((value) => ({ value, label: t.gameForm.motifs[value] })).sort((a, b) => t.formats.compare(a.label, b.label));

/** The two lists of the recommended player count. */
export type CountList = 'bestPlayers' | 'poorPlayers';
type Counts = Pick<GameFormValues, CountList>;

/** The player counts the form offers; saved numbers above them stay visible. */
export const COUNTS = [1, 2, 3, 4, 5, 6, 7, 8];

/** All player counts on offer, ascending: 1 to 8 and whatever above is already chosen or saved. */
export function countChoices(...selections: number[][]): number[] {
	return [...new Set([...COUNTS, ...selections.flat()])].sort((a, b) => a - b);
}

/** The limit from a player count field; an empty or unreadable field means: unknown. */
function bound(text: string): number | null {
	const value = wholeNumber(text);
	return value === null || Number.isNaN(value) ? null : value;
}

/**
 * May this number be chosen? If the allowed player count is known, only within it; a number that is
 * already chosen stays available, so that it can be deselected again.
 */
export function countAvailable(
	values: Pick<GameFormValues, 'minPlayers' | 'maxPlayers'> & Counts,
	list: CountList,
	count: number
): boolean {
	const [min, max] = [bound(values.minPlayers), bound(values.maxPlayers)];
	const inside = (min === null || count >= min) && (max === null || count <= max);
	return inside || values[list].includes(count);
}

/** Selects a number in a list or deselects it; in the other list it disappears. */
export function chooseCount(values: Counts, list: CountList, count: number, on: boolean): Counts {
	const other = list === 'bestPlayers' ? 'poorPlayers' : 'bestPlayers';
	const chosen = on
		? [...new Set([...values[list], count])].sort((a, b) => a - b)
		: values[list].filter((entry) => entry !== count);
	return { [list]: chosen, [other]: on ? values[other].filter((entry) => entry !== count) : values[other] } as Counts;
}

/** The values of a game for the form; `players` are all the account knows, `decimal` writes numbers with decimal places. */
export function formValues(
	game: Game,
	players: { id: number; name: string }[],
	writeDecimal: (value: number) => string = String
): GameFormValues {
	return {
		title: game.title,
		locationIds: [...game.locationIds],
		minPlayers: optional(game.minPlayers),
		maxPlayers: optional(game.maxPlayers),
		bestPlayers: [...game.bestPlayers],
		poorPlayers: [...game.poorPlayers],
		minMinutes: optional(game.minMinutes),
		maxMinutes: optional(game.maxMinutes),
		complexity: optional(game.complexity),
		weight: game.weight === null ? '' : writeDecimal(game.weight),
		categories: [...game.categories],
		tags: [...game.tags],
		mode: optional(game.mode),
		feel: [...game.feel],
		setupMinutes: optional(game.setupMinutes),
		explainMinutes: optional(game.explainMinutes),
		explainers: players.filter(({ id }) => game.explainerIds.includes(id)).map(({ name }) => name),
		description: optional(game.description),
		edition: optional(game.edition),
		year: optional(game.year),
		minAge: optional(game.minAge),
		bggRating: game.bggRating === null ? '' : writeDecimal(game.bggRating),
		bggUrl: optional(game.bggUrl),
		rulesUrl: optional(game.rulesUrl),
		note: optional(game.note),
		color: optional(game.color),
		motif: optional(game.motif),
		playedBefore: game.playedBefore === null ? '' : game.playedBefore ? 'yes' : 'no'
	};
}

/** Like `wholeNumber`, but for several values under one name; whatever is not a whole number becomes `NaN`. */
const counts = (data: FormData, name: string): number[] => data.getAll(name).map((value) => wholeNumber(String(value)) ?? NaN);

/** What was submitted, to fill the form again after an error; empty without data. */
export function submittedValues(data?: FormData): GameFormValues {
	const values = { ...EMPTY };
	for (const name of Object.keys(EMPTY) as (keyof GameFormValues)[]) {
		if (name === 'categories' || name === 'tags' || name === 'feel' || name === 'explainers') {
			values[name] = data ? data.getAll(name).map((entry) => String(entry).trim()).filter(Boolean) : [];
			continue;
		}
		if (name === 'bestPlayers' || name === 'poorPlayers' || name === 'locationIds') {
			// What is not a whole number cannot be shown; the domain has already rejected it.
			values[name] = data ? counts(data, name).filter(Number.isFinite) : [];
			continue;
		}
		const value = data?.get(name);
		if (typeof value === 'string') values[name] = value;
	}
	return values;
}

/** Empty is unknown; whatever is not a whole number becomes `NaN`, and the domain rejects it with a message. */
export function wholeNumber(text: string): number | null {
	const value = text.trim();
	if (value === '') return null;
	return /^\d+$/.test(value) ? Number(value) : NaN;
}

/** Like `wholeNumber`, also with decimal places, after a point or a comma. */
function decimal(text: string): number | null {
	const value = text.trim().replace(',', '.');
	if (value === '') return null;
	return /^\d+(\.\d+)?$/.test(value) ? Number(value) : NaN;
}

/** The complexity that follows from the number in the form; `null` as long as there is no valid one. */
export function weightComplexity(text: string): Complexity | null {
	const weight = decimal(text);
	return weight !== null && weight >= 1 && weight <= 5 ? complexityOf(weight) : null;
}

/** What determines the poster of a game, as it is in the form right now. */
export const posterPreview = (
	values: Pick<GameFormValues, 'title' | 'categories' | 'tags' | 'motif' | 'color'>,
	id: number
): PosterSource => ({
	id,
	title: values.title.trim(),
	categories: values.categories,
	tags: values.tags,
	// A rejected form can contain values that are not on offer.
	motif: MOTIFS.find((motif) => motif === values.motif) ?? null,
	color: PALETTES[Number(values.color) - 1] ? Number(values.color) : null
});

/**
 * The inputs as data for the domain, which checks them. All fields are given, none as estimated
 * (that is what `keptEstimates` is for). `locations` is in the form only if it asks for them (not for
 * archived games); otherwise that value is missing too.
 */
export function inputFromForm(data: FormData): GameInput {
	const values = submittedValues(data);
	const input = {
		title: values.title,
		minPlayers: wholeNumber(values.minPlayers),
		maxPlayers: wholeNumber(values.maxPlayers),
		bestPlayers: counts(data, 'bestPlayers'),
		poorPlayers: counts(data, 'poorPlayers'),
		minMinutes: wholeNumber(values.minMinutes),
		maxMinutes: wholeNumber(values.maxMinutes),
		// The number decides; the form then no longer asks for the level.
		complexity: (weightComplexity(values.weight) ?? (values.complexity || null)) as Complexity | null,
		weight: decimal(values.weight),
		categories: values.categories,
		tags: values.tags,
		mode: (values.mode || null) as Mode | null,
		feel: values.feel as Feel[],
		setupMinutes: wholeNumber(values.setupMinutes),
		explainMinutes: wholeNumber(values.explainMinutes),
		// All as names: the domain matches known players and creates the others.
		explainerIds: [],
		newExplainers: values.explainers,
		description: values.description.replace(/\s+/g, ' ').trim() || null,
		edition: values.edition.trim() || null,
		year: wholeNumber(values.year),
		minAge: wholeNumber(values.minAge),
		// Without the day it was looked up: the domain keeps it for an unchanged rating and takes today for a new one.
		bggRating: decimal(values.bggRating),
		bggUrl: values.bggUrl.trim() || null,
		rulesUrl: values.rulesUrl.trim() || null,
		// Forms send line breaks as CRLF.
		note: values.note.replace(/\r\n/g, '\n').trim() || null,
		color: wholeNumber(values.color),
		motif: (values.motif || null) as MotifName | null,
		playedBefore: values.playedBefore === '' ? null : values.playedBefore === 'yes'
	};
	return (data.has('locations') ? { ...input, locationIds: counts(data, 'locationIds') } : input) as GameInput;
}

/** Player counts, categories and fixed values are sets: order and duplicates change nothing. */
const canonical = (value: unknown): unknown =>
	Array.isArray(value) ? [...new Set(value)].sort((a, b) => (a < b ? -1 : 1)) : value;

/** The estimated fields whose value the form does not change; changed ones become the user's own. */
export function keptEstimates(game: Game, input: Partial<GameInput>): Estimable[] {
	// Compares as JSON, because categories and player counts are lists.
	const same = (field: Estimable) =>
		JSON.stringify(canonical(game[field])) === JSON.stringify(canonical(input[field]));
	return ESTIMABLE.filter((field) => game.estimated.includes(field) && same(field));
}

/** Text from a form has other line breaks than stored text, and the domain trims it. */
const comparable = (value: unknown) => (typeof value === 'string' ? value.replace(/\r\n/g, '\n').trim() : canonical(value));
const alike = (a: unknown, b: unknown) => JSON.stringify(comparable(a)) === JSON.stringify(comparable(b));

/** Whether two states of the form hold the same, so that nothing would be lost. What `before` does not know is not compared. */
export const sameValues = (before: Partial<GameFormValues>, now: GameFormValues): boolean =>
	(Object.keys(before) as (keyof GameFormValues)[]).every((name) => alike(before[name], now[name]));

/** The entries of a list for comparing: names in another spelling (“solo” and “Solo”) are the same. */
const keysOf = (list: unknown[]) => new Set(list.map((entry) => key(String(entry))));

/** The number and the level that goes with it: they are one detail, given in one of two ways. */
const complexityPair = (weight: string, complexity: string) => [weight.replace(',', '.'), weightComplexity(weight) ?? complexity];

/**
 * The form on top of what is stored now (`current`), which others may have changed since it was opened (`before`,
 * empty if that is not known). A field the person did not touch keeps the stored value; in a list they changed, only
 * what they added and removed counts. If both changed the same single value, the form wins: it is the later decision.
 * Without such changes by others the form stays exactly as it is.
 */
export function onTopOf(current: GameFormValues, before: Partial<GameFormValues>, data: FormData): FormData {
	const result = new FormData();
	for (const [name, value] of data) result.append(name, value);
	const take = (name: keyof GameFormValues, entries: (string | number)[]) => {
		result.delete(name);
		for (const entry of entries) result.append(name, String(entry));
	};
	for (const name of Object.keys(EMPTY) as (keyof GameFormValues)[]) {
		if (name === 'complexity' || name === 'weight') continue;
		const [old, now] = [before[name], current[name]];
		// The form may have been opened in another language, with another decimal sign.
		const same = (a: unknown, b: unknown) =>
			name === 'bggRating' ? alike(String(a).replace(',', '.'), String(b).replace(',', '.')) : alike(a, b);
		// Archived games: the form does not ask for locations.
		if (name === 'locationIds' && !data.has('locations')) continue;
		if (old === undefined) continue;
		const asked = Array.isArray(now) || data.has(name);
		if (asked && same(old, now)) continue;
		if (Array.isArray(now) && Array.isArray(old)) {
			const mine = data.getAll(name).map(String);
			const [was, chosen] = [keysOf(old), keysOf(mine)];
			const kept = now.map(String).filter((entry) => chosen.has(key(entry)) || !was.has(key(entry)));
			const there = keysOf(kept);
			take(name, [...kept, ...mine.filter((entry) => !was.has(key(entry)) && !there.has(key(entry)))]);
		} else if (!asked || same(old, data.get(name))) take(name, [now as string]);
	}
	// The form does not ask for the level beside a number; whoever changes one of the two decides about both.
	if (before.weight !== undefined && before.complexity !== undefined) {
		const old = complexityPair(before.weight, before.complexity);
		const mine = complexityPair(String(data.get('weight') ?? ''), String(data.get('complexity') ?? ''));
		if (alike(old, mine) && !alike(old, complexityPair(current.weight, current.complexity))) {
			take('weight', [current.weight]);
			take('complexity', [current.complexity]);
		}
	}
	return result;
}

/** `onTopOf` for values in the browser: `mine` on top of `current`, both coming from `before`. */
export function mergedValues(current: GameFormValues, before: GameFormValues, mine: GameFormValues): GameFormValues {
	const data = new FormData();
	data.append('locations', '');
	for (const [name, value] of Object.entries(mine)) for (const entry of [value].flat()) data.append(name, String(entry));
	return submittedValues(onTopOf(current, before, data));
}

/**
 * The starting point for the next attempt if nobody knows whether the last one (`attempt`) was saved, because the
 * answer got lost. What the person has changed since then counts as a change to that attempt, so that taking something
 * back is not mistaken for “not touched”; the rest still counts from `before`.
 */
export function afterLostAnswer(
	before: Partial<GameFormValues>,
	attempt: GameFormValues,
	mine: GameFormValues
): Partial<GameFormValues> {
	const result: Record<string, unknown> = {};
	for (const name of Object.keys(EMPTY) as (keyof GameFormValues)[]) {
		const [old, tried, now] = [before[name], attempt[name], mine[name]];
		if (old === undefined) continue;
		if (Array.isArray(old) && Array.isArray(tried) && Array.isArray(now)) {
			const [was, sent, chosen] = [keysOf(old), keysOf(tried), keysOf(now)];
			const all = new Map([...old, ...tried, ...now].map((entry) => [key(String(entry)), entry]));
			result[name] = [...all]
				.filter(([entry]) => (chosen.has(entry) === sent.has(entry) ? was : sent).has(entry))
				.map(([, entry]) => entry);
		} else result[name] = alike(tried, now) ? old : tried;
	}
	return result;
}
