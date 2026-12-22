/** Comparison key for names and titles: NFKC, whitespace collapsed and trimmed, lower case. */
export function textKey(s: string): string {
	return s.normalize('NFKC').replace(/\s+/gu, ' ').trim().toLocaleLowerCase('en');
}

// This file also runs in the browser: import nothing from `src/lib/server` and no Node modules. The input schemas are in
// schemas.ts, which only the server loads.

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

/** A title has at most this many characters (UTF-16 units, as `String.length` counts them). */
export const TITLE_MAX = 200;

/** Text to search by may be this long. A title typed with every accent as a character of its own is still far shorter. */
export const SEARCH_MAX = 4000;

/**
 * `textKey` for text to search by, which no schema has checked: limits the length before normalising. `null`: longer
 * than anything it could be compared with, so it matches nothing.
 */
export function searchKey(text: string): string | null {
	const trimmed = text.trim();
	return trimmed.length > SEARCH_MAX ? null : textKey(trimmed);
}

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

/** One row of the bulk import: like a game, but with the name of the location instead of its id. */
export type ImportRow = Omit<NewGameInput, 'locationId' | 'locationIds'> & { location: string };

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

/** Change to a play: all fields optional, without `requestId`, which belongs only to logging a play. */
export type PlayPatch = Partial<Omit<PlayInput, 'requestId'>>;
