// Translates between the form for games and `GameInput`. Also runs in the browser.
import type { PosterSource } from '#lib/games/poster.js';
import {
	complexityOf,
	ESTIMABLE,
	type Complexity,
	type Estimable,
	type Feel,
	type Game,
	type GameInput,
	type Mode,
	type MotifName
} from '#lib/games/types.js';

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

const MOTIF_LABELS: Record<MotifName, string> = {
	mountains: 'Mountains',
	bird: 'Bird',
	planet: 'Planet',
	mars: 'Mars',
	tiles: 'Tiles',
	factory: 'Factory',
	castle: 'Castle',
	island: 'Island',
	agents: 'Agents',
	pyramid: 'Pyramid',
	crown: 'Crown',
	tree: 'Tree',
	dice: 'Dice',
	pencil: 'Pencil',
	meeples: 'Meeples',
	globe: 'Globe',
	cauldron: 'Cauldron',
	field: 'Field',
	moon: 'Moon',
	gem: 'Gem',
	train: 'Train'
};

/** The motifs to choose from, sorted by their label. */
export const MOTIF_CHOICES = Object.entries(MOTIF_LABELS)
	.map(([value, label]) => ({ value, label }))
	.sort((a, b) => a.label.localeCompare(b.label, 'en'));

/** The names of the poster colours 1 to 8, in the order of `PALETTES`. */
export const COLOR_NAMES = ['Yellow', 'Light blue', 'Orange', 'Night blue', 'Light green', 'Pink', 'Teal', 'Lilac'];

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

/** The values of a game for the form; `players` are all the account knows. */
export function formValues(game: Game, players: { id: number; name: string }[]): GameFormValues {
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
		weight: optional(game.weight),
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
		bggRating: optional(game.bggRating),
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
	motif: Object.hasOwn(MOTIF_LABELS, values.motif) ? (values.motif as MotifName) : null,
	color: COLOR_NAMES[Number(values.color) - 1] ? Number(values.color) : null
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

/** What the form was opened with, from its hidden field; empty if it is missing or unreadable. */
function openedWith(data: FormData): Partial<Record<keyof GameFormValues, unknown>> {
	try {
		const before: unknown = JSON.parse(String(data.get('before') ?? 'null'));
		return typeof before === 'object' && before !== null ? before : {};
	} catch {
		return {};
	}
}

/** Text from a form has other line breaks than stored text, and the domain trims it. */
const comparable = (value: unknown) => (typeof value === 'string' ? value.replace(/\r\n/g, '\n').trim() : canonical(value));
const alike = (a: unknown, b: unknown) => JSON.stringify(comparable(a)) === JSON.stringify(comparable(b));

/**
 * The form on top of what is stored now (`current`), which others may have changed since it was opened. A field
 * the person did not touch keeps the stored value; in a list they changed, only what they added and removed
 * counts. If both changed the same single value, the form wins: it is the later decision. Without such changes by
 * others the form stays exactly as it is.
 */
export function onTopOf(current: GameFormValues, data: FormData): FormData {
	const before = openedWith(data);
	const result = new FormData();
	for (const [name, value] of data) result.append(name, value);
	for (const name of Object.keys(EMPTY) as (keyof GameFormValues)[]) {
		const [old, now] = [before[name], current[name]];
		// Archived games: the form does not ask for locations.
		if (name === 'locationIds' && !data.has('locations')) continue;
		if (old === undefined || Array.isArray(now) !== Array.isArray(old)) continue;
		// The form does not ask for every field at all times, for the complexity not beside a number, for example.
		const asked = Array.isArray(now) || data.has(name);
		if (asked && alike(old, now)) continue;
		let next: (string | number)[];
		if (Array.isArray(now)) {
			const [was, mine] = [(old as unknown[]).map(String), data.getAll(name).map(String)];
			const kept = now.map(String).filter((entry) => mine.includes(entry) || !was.includes(entry));
			next = [...kept, ...mine.filter((entry) => !was.includes(entry) && !kept.includes(entry))];
		} else {
			if (asked && !alike(old, data.get(name))) continue;
			next = [now];
		}
		result.delete(name);
		for (const entry of next) result.append(name, String(entry));
	}
	return result;
}
