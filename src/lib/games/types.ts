import { z } from 'zod';

/** Comparison key for names and titles: NFKC, whitespace collapsed and trimmed, lower case. */
export function textKey(s: string): string {
	return s.normalize('NFKC').replace(/\s+/gu, ' ').trim().toLocaleLowerCase('en');
}

// This file also runs in the browser: import nothing from `src/lib/server` and no Node modules.

export const COMPLEXITIES = ['light', 'medium', 'heavy'] as const;
export type Complexity = (typeof COMPLEXITIES)[number];

/** The complexity that follows from the number from 1 to 5: light below 2, heavy from 3. */
export const complexityOf = (weight: number): Complexity =>
	weight < 2 ? 'light' : weight < 3 ? 'medium' : 'heavy';

/** Who plays against whom. The database allows exactly these (migrations/0005). */
export const MODES = ['competitive', 'cooperative', 'teams'] as const;
export type Mode = (typeof MODES)[number];

/** What an evening with the game feels like. */
export const FEELS = ['sociable', 'thinky', 'relaxed', 'tense'] as const;
export type Feel = (typeof FEELS)[number];

/** How a play went, for the whole table. The database allows exactly these (migrations/0007). */
export const OUTCOMES = ['great', 'okay', 'didnt_fit'] as const;
export type Outcome = (typeof OUTCOMES)[number];

/** Why a play didn’t fit; only together with that answer. */
export const OUTCOME_REASONS = [
	'wrong_group',
	'too_many_players',
	'too_few_players',
	'too_long',
	'too_complicated',
	'wrong_mood'
] as const;
export type OutcomeReason = (typeof OUTCOME_REASONS)[number];

/** The scenes the poster of a game can show. The database allows exactly these (migrations/0004). */
export const MOTIFS = [
	'mountains',
	'bird',
	'planet',
	'mars',
	'tiles',
	'factory',
	'castle',
	'island',
	'agents',
	'pyramid',
	'crown',
	'tree',
	'dice',
	'pencil',
	'meeples',
	'globe',
	'cauldron',
	'field',
	'moon',
	'gem',
	'train'
] as const;
export type MotifName = (typeof MOTIFS)[number];

/** Details the AI may estimate. The order is the one in which `estimated` is stored. */
export const ESTIMABLE = [
	'minPlayers',
	'maxPlayers',
	'bestPlayers',
	'poorPlayers',
	'minMinutes',
	'maxMinutes',
	'complexity',
	'categories',
	'tags',
	'year',
	'minAge',
	'weight',
	'mode',
	'feel',
	'setupMinutes',
	'explainMinutes'
] as const;
export type Estimable = (typeof ESTIMABLE)[number];

export interface GameInput {
	title: string;
	/**
	 * Where the game is kept: a single location, or several in `locationIds`. One of the two is needed when
	 * creating. A single one replaces all others; given together, it is the first one of the list.
	 */
	locationId?: number;
	locationIds?: number[];
	/** How many players the box allows. */
	minPlayers?: number | null;
	maxPlayers?: number | null;
	/**
	 * The player counts the game works best with and those it is not great with: ascending, no
	 * duplicates, no number in both lists and, where the allowed player count is known, all within it.
	 * Empty means: unknown.
	 */
	bestPlayers?: number[];
	poorPlayers?: number[];
	minMinutes?: number | null;
	maxMinutes?: number | null;
	/** Follows from `weight` as long as that is known. */
	complexity?: Complexity | null;
	/** Names from the list of the account, in the order given; unknown ones are added to the list on saving. */
	categories?: string[];
	/** The same with the list of tags: whatever else is worth finding again. */
	tags?: string[];
	edition?: string | null;
	/** The year this edition came out. */
	year?: number | null;
	/** What the game is about, in one sentence. */
	description?: string | null;
	minAge?: number | null;
	/** Complexity as a number from 1 (light) to 5 (heavy), as on BoardGameGeek; two decimal places. */
	weight?: number | null;
	/** Rating on BoardGameGeek, 1 to 10, and the calendar day it was looked up; without a day: today. */
	bggRating?: number | null;
	bggRatedOn?: string | null;
	/** Links, only `http` and `https`. */
	bggUrl?: string | null;
	rulesUrl?: string | null;
	mode?: Mode | null;
	feel?: Feel[];
	setupMinutes?: number | null;
	/** How long it takes to explain the rules. */
	explainMinutes?: number | null;
	/** The players who can explain the rules, ascending by id. */
	explainerIds?: number[];
	/** Names for the same list, which match existing players or are created. */
	newExplainers?: string[];
	note?: string | null;
	/** Colour set of the poster, 1 to 8; empty: by motif or id. */
	color?: number | null;
	/** Scene of the poster; empty: by its kind. Decoration rather than a detail, so it cannot be estimated. */
	motif?: MotifName | null;
	playedBefore?: boolean | null;
	estimated?: Estimable[];
}

export interface ExpansionInput {
	name: string;
	year?: number | null;
	/** Link to the rules, only `http` and `https`. */
	rulesUrl?: string | null;
	/** Number of players and playing time with this expansion; empty: as without it, or unknown. */
	minPlayers?: number | null;
	maxPlayers?: number | null;
	minMinutes?: number | null;
	maxMinutes?: number | null;
}

export interface Expansion extends Required<ExpansionInput> {
	id: number;
}

/** A game to be created; its expansions can come along. Afterwards they are changed one by one. */
export type NewGameInput = GameInput & { expansions?: ExpansionInput[] };

export interface Game extends Required<Omit<GameInput, 'locationId' | 'locationIds' | 'newExplainers'>> {
	id: number;
	/** By year, then by name. */
	expansions: Expansion[];
	/** The first location; `null` only for archived games whose locations were deleted. */
	locationId: number | null;
	/** All locations, the first one first. */
	locationIds: number[];
	imageId: string | null;
	archivedAt: string | null;
}

// Whether a value is missing or of the wrong kind, people get a message that fits.
const kind = (wrong: string, missing: string) => (issue: z.core.$ZodRawIssue) =>
	issue.input === undefined ? missing : wrong;

/** A title has at most this many characters (UTF-16 units, as `String.length` counts them). */
export const TITLE_MAX = 200;

/** Cuts to at most `max` UTF-16 units without tearing apart a character made of two units (emoji). */
export function cutText(value: string, max: number): string {
	if (value.length <= max) return value;
	const last = value.charCodeAt(max - 1);
	// If the rest ends in the middle of a pair (high unit first), that unit goes as well.
	return value.slice(0, last >= 0xd800 && last <= 0xdbff ? max - 1 : max);
}

// Characters without a picture of their own: spaces, control characters, everything Unicode wants ignored when it
// cannot be shown (zero-width characters, soft hyphen, Hangul fillers) and the empty Braille pattern.
const INVISIBLE = /^[\s\p{Cc}\p{Default_Ignorable_Code_Point}\u2800]*$/u;
/** Can at least one character of a name be seen? */
export const isVisible = (value: string): boolean => !INVISIBLE.test(value);

const text = (label: string, max: number, missing: string) =>
	z
		.string({ error: kind(`The ${label} must be text.`, missing) })
		.trim()
		.min(1, missing)
		.max(max, `The ${label} is too long (at most ${max} characters).`)
		.refine(isVisible, missing);

/** Name of a location or player: trimmed, 1 to 200 characters, at least one of them visible. */
export const nameSchema = text('name', 200, 'Enter a name.');

const whole = (message: string, min: number, max: number) =>
	z
		.number({ error: message })
		.int(message)
		.min(min, message)
		.max(max, message);

/** Number of players: whole number from 1 to 999. */
export const playerCountSchema = whole('The number of players must be a whole number from 1 to 999.', 1, 999);
/** Playing time: whole minutes from 1 to 6000. */
export const minutesSchema = whole('The playing time must be a whole number of minutes from 1 to 6000.', 1, 6000);
export const complexitySchema = z.enum(COMPLEXITIES, {
	error: 'The complexity must be light, medium or heavy.'
});

/** Name of a category or tag: trimmed, 1 to 40 characters. */
const labelSchema = (noun: string, plural: string) =>
	z
		.string({ error: `A ${noun} must be text.` })
		.trim()
		.min(1, `A ${noun} can’t be empty.`)
		.max(40, `A ${noun} can have at most 40 characters.`)
		.refine(isVisible, `A ${noun} can’t be empty.`)
		// Everywhere several are listed with commas between them; one with a comma would look like two.
		.refine(
			(name) => !name.includes(','),
			`A ${noun} can’t contain a comma. Give several ${plural} as separate entries of the list.`
		);
export const categoryNameSchema = labelSchema('category', 'categories');
export const tagNameSchema = labelSchema('tag', 'tags');

const DAYS_IN_MONTH = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

/** Is `value` a calendar day of the form `YYYY-MM-DD` (Gregorian, with leap years)? */
export function isCalendarDate(value: string): boolean {
	const match = /^(\d{4})-(\d{2})-(\d{2})$/u.exec(value);
	if (!match) return false;
	const [year, month, day] = [Number(match[1]), Number(match[2]), Number(match[3])];
	if (month < 1 || month > 12 || day < 1) return false;
	const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
	return day <= (month === 2 && leap ? 29 : DAYS_IN_MONTH[month - 1]);
}

const DATE_MESSAGE = 'The date must be a valid day in the format YYYY-MM-DD.';

/** Calendar day `YYYY-MM-DD`; the domain checks whether it is in the future. */
export const dateSchema = z
	.string({ error: DATE_MESSAGE })
	.refine(isCalendarDate, { error: DATE_MESSAGE });

/** Note on a game or a play: text up to 2000 characters, optional and can be emptied. */
const noteSchema = z
	.string({ error: 'The note must be text.' })
	.max(2000, 'The note is too long (at most 2000 characters).')
	.nullable()
	.optional();

/** List of player counts, ascending and without duplicates; at most 20 entries in the input. */
const playerListSchema = z
	.array(playerCountSchema, { error: 'The player counts must be a list.' })
	.max(20, 'You can give at most 20 player counts.')
	.transform((counts) => [...new Set(counts)].sort((a, b) => a - b));

const ESTIMATED_MESSAGE = `Only these fields can be estimated: ${ESTIMABLE.join(', ')}.`;

/** Optional text that can be emptied; blank text counts as empty. */
const optionalText = (label: string, max: number) =>
	z
		.string({ error: `The ${label} must be text.` })
		.trim()
		.max(max, `The ${label} is too long (at most ${max} characters).`)
		.transform((value) => value || null)
		.nullable()
		.optional();

/** Number with at most two decimal places; more are rounded. */
const decimal = (message: string, min: number, max: number) =>
	z
		.number({ error: message })
		.min(min, message)
		.max(max, message)
		.transform((value) => Math.round(value * 100) / 100);

/** The normalised address, or `null` if it is not a complete `http` or `https` link. */
function webAddress(value: string): string | null {
	// The URL parser would also complete “https:example.org”.
	if (!/^https?:\/\//iu.test(value) || !URL.canParse(value)) return null;
	return new URL(value).href;
}

/** Link to a page. Only `http` and `https`: the app shows it as a link to click. */
const linkSchema = (label: string) => {
	const message = `The ${label} must be a complete address that starts with https:// or http://.`;
	return z
		.string({ error: message })
		.trim()
		.max(1000, `The ${label} is too long (at most 1000 characters).`)
		.transform((value, context) => {
			const address = webAddress(value);
			if (address !== null) return address;
			context.addIssue({ code: 'custom', message });
			return z.NEVER;
		})
		.nullable()
		.optional();
};

/** List of fixed values: without duplicates, in the order in which the app knows them. */
const choices = <const T extends readonly [string, ...string[]]>(label: string, values: T) => {
	const message = `The ${label} must be a list of these: ${values.join(', ')}.`;
	return z
		.array(z.enum(values, { error: message }), { error: message })
		.max(50, message)
		.transform((chosen) => values.filter((value) => (chosen as string[]).includes(value)) as T[number][])
		.optional();
};

const EXPLAINERS_MESSAGE = 'The players who can explain the rules must be given as a list of ids.';

const locationIdField = z
	.number({ error: 'Choose a location.' })
	.int('Choose a location.')
	.positive('Choose a location.');

const gameObject = z.strictObject(
	{
		title: text('title', TITLE_MAX, 'Enter a title.'),
		locationId: locationIdField.optional(),
		locationIds: z
			.array(locationIdField, { error: 'The locations must be given as a list of ids.' })
			.min(1, 'A game needs at least one location.')
			.max(50, 'A game can have at most 50 locations.')
			.transform((ids) => [...new Set(ids)])
			.optional(),
		minPlayers: playerCountSchema.nullable().optional(),
		maxPlayers: playerCountSchema.nullable().optional(),
		bestPlayers: playerListSchema.optional(),
		poorPlayers: playerListSchema.optional(),
		minMinutes: minutesSchema.nullable().optional(),
		maxMinutes: minutesSchema.nullable().optional(),
		complexity: complexitySchema.nullable().optional(),
		categories: z
			.array(categoryNameSchema, { error: 'The categories must be a list.' })
			.max(20, 'A game can have at most 20 categories.')
			.optional(),
		tags: z
			.array(tagNameSchema, { error: 'The tags must be a list.' })
			.max(20, 'A game can have at most 20 tags.')
			.optional(),
		edition: optionalText('edition', 100),
		year: whole('The year must be a whole number from 1000 to 2100.', 1000, 2100).nullable().optional(),
		description: optionalText('description', 300),
		minAge: whole('The minimum age must be a whole number from 1 to 99.', 1, 99).nullable().optional(),
		weight: decimal('The complexity number must be from 1 to 5.', 1, 5).nullable().optional(),
		bggRating: decimal('The BoardGameGeek rating must be a number from 1 to 10.', 1, 10)
			.nullable()
			.optional(),
		bggRatedOn: dateSchema.nullable().optional(),
		bggUrl: linkSchema('BoardGameGeek link'),
		rulesUrl: linkSchema('link to the rules'),
		mode: z
			.enum(MODES, { error: `The mode must be one of these: ${MODES.join(', ')}.` })
			.nullable()
			.optional(),
		feel: choices('feel', FEELS),
		setupMinutes: whole('The time to set up must be a whole number of minutes from 0 to 600.', 0, 600)
			.nullable()
			.optional(),
		explainMinutes: whole(
			'The time to explain the rules must be a whole number of minutes from 0 to 600.',
			0,
			600
		)
			.nullable()
			.optional(),
		explainerIds: z
			.array(z.number({ error: EXPLAINERS_MESSAGE }).int(EXPLAINERS_MESSAGE).positive(EXPLAINERS_MESSAGE), {
				error: EXPLAINERS_MESSAGE
			})
			.max(50, 'You can give at most 50 players who can explain the rules.')
			.transform((ids) => [...new Set(ids)].sort((a, b) => a - b))
			.optional(),
		newExplainers: z
			.array(nameSchema, { error: 'The new players must be given as a list of names.' })
			.max(50, 'You can give at most 50 players who can explain the rules.')
			.optional(),
		note: noteSchema,
		color: whole('The colour must be a number from 1 to 8.', 1, 8).nullable().optional(),
		motif: z
			.enum(MOTIFS, { error: `The motif must be one of these: ${MOTIFS.join(', ')}.` })
			.nullable()
			.optional(),
		playedBefore: z
			.boolean({ error: '“Played before” must be yes, no or unknown.' })
			.nullable()
			.optional(),
		// The raw list is limited; duplicate entries are dropped, and after that there are at most as many as
		// there are fields that can be estimated.
		estimated: z
			.array(z.enum(ESTIMABLE, { error: ESTIMATED_MESSAGE }), { error: ESTIMATED_MESSAGE })
			.max(50, 'The list of estimated fields is too long (at most 50 entries).')
			.transform((fields) => [...new Set(fields)])
			.optional()
	},
	{
		error: (issue) =>
			issue.code === 'unrecognized_keys'
				? `Unknown field: ${issue.keys.join(', ')}.`
				: 'The game must be given as an object.'
	}
);

const expansionObject = z.strictObject(
	{
		name: nameSchema,
		year: gameObject.shape.year,
		rulesUrl: gameObject.shape.rulesUrl,
		minPlayers: gameObject.shape.minPlayers,
		maxPlayers: gameObject.shape.maxPlayers,
		minMinutes: gameObject.shape.minMinutes,
		maxMinutes: gameObject.shape.maxMinutes
	},
	{
		error: (issue) =>
			issue.code === 'unrecognized_keys'
				? `Unknown field: ${issue.keys.join(', ')}.`
				: 'The expansion must be given as an object.'
	}
);

/** Shape and limits of an expansion, shared by form, REST and MCP. */
export const expansionInputSchema: z.ZodType<ExpansionInput> = expansionObject;
export const expansionInputPatchSchema: z.ZodType<Partial<ExpansionInput>> = expansionObject.partial();
/** The object schema behind `expansionInputSchema`, so that other schemas can extend it (MCP tools). */
export const expansionObjectSchema = expansionObject;

const newGameObject = gameObject.extend({
	expansions: z
		.array(expansionObject, { error: 'The expansions must be given as a list.' })
		.max(50, 'You can give at most 50 expansions.')
		.optional()
});

/**
 * Shape and limits of a game, shared by form, REST, MCP and import. Unknown fields are rejected, title
 * and categories are trimmed. Rules that need stored values or other records (ranges across patches, location
 * within the account) are checked by the domain.
 */
export const gameInputSchema: z.ZodType<NewGameInput> = newGameObject;

/** The object schema behind `gameInputSchema`, so that other schemas can extend it (MCP tools). */
export const gameObjectSchema = gameObject;
export const newGameObjectSchema = newGameObject;

/** Like `gameInputSchema`, but with all fields optional and without the expansions, for changes. */
export const gameInputPatchSchema: z.ZodType<Partial<GameInput>> = gameObject.partial();

/** One row of the bulk import: like a game, but with the name of the location instead of its id. */
export type ImportRow = Omit<NewGameInput, 'locationId' | 'locationIds'> & { location: string };

/** Like `gameInputSchema`, with `location` (name, matched through `textKey`) instead of `locationId`. */
export const importRowSchema: z.ZodType<ImportRow> = newGameObject
	.omit({ locationId: true, locationIds: true })
	.extend({ location: text('location', 200, 'Give the name of the location.') });

export interface PlayInput {
	gameId: number;
	/** Calendar day `YYYY-MM-DD` in Europe/Berlin; today if not given. */
	playedOn?: string;
	/** If not given, the location of the game; `null` for none. */
	locationId?: number | null;
	/** Any other place, for a game that was taken along; not together with `locationId`. */
	locationName?: string;
	playerIds?: number[];
	/** Names of regular players: they match existing ones or are added to the list. */
	newPlayers?: string[];
	/**
	 * Names of people who only joined this play. They never get onto the list of players; a name that
	 * belongs to a player means that player.
	 */
	guests?: string[];
	/** The expansions of the game that were used. */
	expansionIds?: number[];
	note?: string | null;
	/** How this one play went, no rating of the game; `null` for no answer. */
	outcome?: Outcome | null;
	/** Only with the outcome `didnt_fit`. */
	outcomeReasons?: OutcomeReason[];
	/** Names of the people of this play who won it, several for a team or a tie; not for a cooperative game. */
	winners?: string[];
	/** Only for a cooperative game: won or lost together; `null` for not recorded. */
	won?: boolean | null;
	/** Identifier chosen by the client: the same identifier yields the same play. */
	requestId?: string;
}

export interface Play {
	id: number;
	game: { id: number; title: string };
	playedOn: string;
	/** The location of the play; `null` without a location or after it was deleted. */
	locationId: number | null;
	/** Name of the location when the play was logged; stays even if the location is renamed or deleted. */
	locationName: string | null;
	players: { id: number; name: string }[];
	/** Who only joined this play. They count as players. */
	guests: { id: number; name: string }[];
	/** The expansions that were used; `id` is `null` for one that has been deleted since, its name stays. */
	expansions: { id: number | null; name: string }[];
	note: string | null;
	/** How this one play went; `null` without an answer. */
	outcome: Outcome | null;
	/** Empty unless the outcome is `didnt_fit`. */
	outcomeReasons: OutcomeReason[];
	/** Names of those who won, in the order of `players` and `guests`; empty if nobody was recorded. */
	winners: string[];
	/** A cooperative game won or lost together; `null` if that was not recorded. */
	won: boolean | null;
}

/** A play has at most this many players. */
export const MAX_PLAYERS_PER_PLAY = 999;
const PLAYERS_MESSAGE = `A play can have at most ${MAX_PLAYERS_PER_PLAY} players.`;

const EXPANSIONS_MESSAGE = 'The expansions must be given as a list of ids.';

const playObject = z.strictObject(
	{
		gameId: z
			.number({ error: 'Choose a game.' })
			.int('Choose a game.')
			.positive('Choose a game.'),
		playedOn: dateSchema.optional(),
		locationId: z
			.number({ error: 'The location must be an id or empty.' })
			.int('The location must be an id or empty.')
			.positive('The location must be an id or empty.')
			.nullable()
			.optional(),
		locationName: text('place', 200, 'Say where you played, or leave the place out.').optional(),
		playerIds: z
			.array(
				z
					.number({ error: 'A player must be given as an id.' })
					.int('A player must be given as an id.')
					.positive('A player must be given as an id.'),
				{ error: 'The players must be given as a list of ids.' }
			)
			.max(MAX_PLAYERS_PER_PLAY, PLAYERS_MESSAGE)
			.optional(),
		newPlayers: z
			.array(nameSchema, { error: 'The new players must be given as a list of names.' })
			.max(MAX_PLAYERS_PER_PLAY, PLAYERS_MESSAGE)
			.optional(),
		guests: z
			.array(nameSchema, { error: 'The guests must be given as a list of names.' })
			.max(MAX_PLAYERS_PER_PLAY, PLAYERS_MESSAGE)
			.optional(),
		expansionIds: z
			.array(z.number({ error: EXPANSIONS_MESSAGE }).int(EXPANSIONS_MESSAGE).positive(EXPANSIONS_MESSAGE), {
				error: EXPANSIONS_MESSAGE
			})
			.max(50, 'A play can have at most 50 expansions.')
			.optional(),
		note: noteSchema,
		outcome: z
			.enum(OUTCOMES, { error: `The outcome must be one of these: ${OUTCOMES.join(', ')}.` })
			.nullable()
			.optional(),
		outcomeReasons: choices('outcome reasons', OUTCOME_REASONS),
		winners: z
			.array(nameSchema, { error: 'The winners must be given as a list of names.' })
			.max(MAX_PLAYERS_PER_PLAY, PLAYERS_MESSAGE)
			.optional(),
		won: z.boolean({ error: '“Won together” must be yes, no or empty.' }).nullable().optional(),
		requestId: z
			.string({ error: 'The request id must be text with 8 to 100 characters.' })
			.min(8, 'The request id must be text with 8 to 100 characters.')
			.max(100, 'The request id must be text with 8 to 100 characters.')
			.optional()
	},
	{
		error: (issue) =>
			issue.code === 'unrecognized_keys'
				? `Unknown field: ${issue.keys.join(', ')}.`
				: 'The play must be given as an object.'
	}
);

/**
 * Shape and limits of a play, shared by form, REST and MCP, just as strict as `gameInputSchema`.
 * Whether game, location and players belong to the account and whether the date is not in the future is
 * checked by the domain.
 */
export const playInputSchema: z.ZodType<PlayInput> = playObject;

/** The object schema behind `playInputSchema`, so that other schemas can extend it (MCP tools). */
export const playObjectSchema = playObject;

/** Change to a play: all fields optional, without `requestId`, which belongs only to logging a play. */
export type PlayPatch = Partial<Omit<PlayInput, 'requestId'>>;

/** Like `playInputSchema`, but with all fields optional and without `requestId`. */
export const playInputPatchSchema: z.ZodType<PlayPatch> = playObject
	.omit({ requestId: true })
	.partial();
