// Translates between the form for games and `GameInput`. Also runs in the browser.
import type { PosterSource } from '#lib/games/poster.js';
import {
	ESTIMABLE,
	type Complexity,
	type Estimable,
	type Game,
	type GameInput,
	type MotifName
} from '#lib/games/types.js';

/**
 * The fields of the form as they are in the browser: text, and for the lists of the recommended
 * player count the chosen numbers.
 */
export interface GameFormValues {
	title: string;
	locationId: string;
	minPlayers: string;
	maxPlayers: string;
	bestPlayers: number[];
	poorPlayers: number[];
	minMinutes: string;
	maxMinutes: string;
	complexity: string;
	tags: string;
	note: string;
	color: string;
	motif: string;
	playedBefore: string;
}

const EMPTY: GameFormValues = {
	title: '',
	locationId: '',
	minPlayers: '',
	maxPlayers: '',
	bestPlayers: [],
	poorPlayers: [],
	minMinutes: '',
	maxMinutes: '',
	complexity: '',
	tags: '',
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
	const value = number(text);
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

/** The values of a game for the form. */
export function formValues(game: Game): GameFormValues {
	return {
		title: game.title,
		locationId: optional(game.locationId),
		minPlayers: optional(game.minPlayers),
		maxPlayers: optional(game.maxPlayers),
		bestPlayers: [...game.bestPlayers],
		poorPlayers: [...game.poorPlayers],
		minMinutes: optional(game.minMinutes),
		maxMinutes: optional(game.maxMinutes),
		complexity: optional(game.complexity),
		tags: game.tags.join(', '),
		note: optional(game.note),
		color: optional(game.color),
		motif: optional(game.motif),
		playedBefore: game.playedBefore === null ? '' : game.playedBefore ? 'yes' : 'no'
	};
}

/** Like `number`, but for several values under one name; whatever is not a whole number becomes `NaN`. */
const counts = (data: FormData, name: string): number[] => data.getAll(name).map((value) => number(String(value)) ?? NaN);

/** What was submitted, to fill the form again after an error; empty without data. */
export function submittedValues(data?: FormData): GameFormValues {
	const values = { ...EMPTY };
	for (const name of Object.keys(EMPTY) as (keyof GameFormValues)[]) {
		if (name === 'bestPlayers' || name === 'poorPlayers') {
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
function number(text: string): number | null {
	const value = text.trim();
	if (value === '') return null;
	return /^\d+$/.test(value) ? Number(value) : NaN;
}

/** The tags from the “Tags” field, separated by commas. */
const tagList = (text: string): string[] =>
	text
		.split(',')
		.map((tag) => tag.trim())
		.filter(Boolean);

/** What determines the poster of a game, as it is in the form right now. */
export const posterPreview = (
	values: Pick<GameFormValues, 'title' | 'tags' | 'motif' | 'color'>,
	id: number
): PosterSource => ({
	id,
	title: values.title.trim(),
	tags: tagList(values.tags),
	// A rejected form can contain values that are not on offer.
	motif: Object.hasOwn(MOTIF_LABELS, values.motif) ? (values.motif as MotifName) : null,
	color: COLOR_NAMES[Number(values.color) - 1] ? Number(values.color) : null
});

/**
 * The inputs as data for the domain, which checks them. All fields are given, none as estimated
 * (that is what `keptEstimates` is for). Without the field for the location (for archived games),
 * that value is missing too.
 */
export function inputFromForm(data: FormData): GameInput {
	const values = submittedValues(data);
	const input = {
		title: values.title,
		minPlayers: number(values.minPlayers),
		maxPlayers: number(values.maxPlayers),
		bestPlayers: counts(data, 'bestPlayers'),
		poorPlayers: counts(data, 'poorPlayers'),
		minMinutes: number(values.minMinutes),
		maxMinutes: number(values.maxMinutes),
		complexity: (values.complexity || null) as Complexity | null,
		tags: tagList(values.tags),
		// Forms send line breaks as CRLF.
		note: values.note.replace(/\r\n/g, '\n').trim() || null,
		color: number(values.color),
		motif: (values.motif || null) as MotifName | null,
		playedBefore: values.playedBefore === '' ? null : values.playedBefore === 'yes'
	};
	return (data.has('locationId') ? { ...input, locationId: number(values.locationId) ?? NaN } : input) as GameInput;
}

/** Player counts are a set: order and duplicates change nothing. */
const canonical = (value: unknown): unknown =>
	Array.isArray(value) && value.every((entry) => typeof entry === 'number')
		? [...new Set(value)].sort((a, b) => a - b)
		: value;

/** The estimated fields whose value the form does not change; changed ones become the user's own. */
export function keptEstimates(game: Game, input: Partial<GameInput>): Estimable[] {
	// Compares as JSON, because tags and player counts are lists.
	const same = (field: Estimable) =>
		JSON.stringify(canonical(game[field])) === JSON.stringify(canonical(input[field]));
	return ESTIMABLE.filter((field) => game.estimated.includes(field) && same(field));
}
