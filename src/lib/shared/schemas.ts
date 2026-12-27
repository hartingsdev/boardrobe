// The input schemas: shape and limits of what form, REST and MCP send. Only the server loads them; what they share with
// the browser is in types.ts. An error is a problem with a code, so that the interface can show it in its language; the
// message of the schema is the English sentence for it, which REST and MCP pass on.
import { z } from 'zod';
import { englishText, problem, type Problem } from '../texts/problem.js';
import { LINK_LIFETIMES, LINK_NAME_MAX, LINK_NOTE_MAX } from './share-link.js';
import {
	COMPLEXITIES,
	ESTIMABLE,
	FEELS,
	MAX_PLAYERS_PER_PLAY,
	MODES,
	MOTIFS,
	OUTCOMES,
	OUTCOME_REASONS,
	TITLE_MAX,
	isCalendarDate,
	isVisible,
	type ExpansionInput,
	type GameInput,
	type ImportRow,
	type NewGameInput,
	type PlayInput,
	type PlayPatch
} from './types.js';

/** Zod keeps what a schema adds to its issue, so the problem arrives together with the message. */
interface WithProblem {
	problem?: Problem;
}

/** The parameter of a schema or a check that fails with this problem. */
const say = (choose: Problem | ((issue: z.core.$ZodRawIssue) => Problem)) => ({
	error: (issue: z.core.$ZodRawIssue): string => {
		const one = typeof choose === 'function' ? choose(issue) : choose;
		(issue as WithProblem).problem = one;
		return englishText(one);
	}
});

/** The problem behind an issue; schemas that only REST and MCP use have none, just their English message. */
export const problemOf = (issue: z.core.$ZodIssue): Problem | undefined => (issue as WithProblem).problem;

// Whether a value is missing or of the wrong kind, people get a message that fits.
const text = (max: number, { missing, wrong, tooLong }: Record<'missing' | 'wrong' | 'tooLong', Problem>) =>
	z
		.string(say((issue) => (issue.input === undefined ? missing : wrong)))
		.trim()
		.min(1, say(missing))
		.max(max, say(tooLong))
		.refine(isVisible, say(missing));

/** Name of a location or player: trimmed, 1 to 200 characters, at least one of them visible. */
export const nameSchema = text(200, {
	missing: problem('nameMissing'),
	wrong: problem('nameNotText'),
	tooLong: problem('nameTooLong', 200)
});

const whole = (wrong: Problem, min: number, max: number) =>
	z.number(say(wrong)).int(say(wrong)).min(min, say(wrong)).max(max, say(wrong));

/** Number of players: whole number from 1 to 999. */
export const playerCountSchema = whole(problem('playerCount'), 1, 999);
/** Playing time: whole minutes from 1 to 6000. */
export const minutesSchema = whole(problem('minutes'), 1, 6000);
export const complexitySchema = z.enum(COMPLEXITIES, say(problem('complexity')));

/** Name of a category or tag: trimmed, 1 to 40 characters. */
const labelSchema = (wrong: Problem, empty: Problem, tooLong: Problem, comma: Problem) =>
	z
		.string(say(wrong))
		.trim()
		.min(1, say(empty))
		.max(40, say(tooLong))
		.refine(isVisible, say(empty))
		// Everywhere several are listed with commas between them; one with a comma would look like two.
		.refine((name) => !name.includes(','), say(comma));
export const categoryNameSchema = labelSchema(
	problem('categoryNotText'),
	problem('categoryEmpty'),
	problem('categoryTooLong', 40),
	problem('categoryComma')
);
export const tagNameSchema = labelSchema(
	problem('tagNotText'),
	problem('tagEmpty'),
	problem('tagTooLong', 40),
	problem('tagComma')
);

/** Calendar day `YYYY-MM-DD`; the domain checks whether it is in the future. */
export const dateSchema = z.string(say(problem('date'))).refine(isCalendarDate, say(problem('date')));

/** Note on a game or a play: text up to 2000 characters, optional and can be emptied. */
const noteSchema = z
	.string(say(problem('noteNotText')))
	.max(2000, say(problem('noteTooLong', 2000)))
	.nullable()
	.optional();

/** List of player counts, ascending and without duplicates; at most 20 entries in the input. */
const playerListSchema = z
	.array(playerCountSchema, say(problem('playerCountsNotList')))
	.max(20, say(problem('playerCountsTooMany', 20)))
	.transform((counts) => [...new Set(counts)].sort((a, b) => a - b));

/** Optional text that can be emptied; blank text counts as empty. */
const optionalText = (max: number, wrong: Problem, tooLong: Problem) =>
	z
		.string(say(wrong))
		.trim()
		.max(max, say(tooLong))
		.transform((value) => value || null)
		.nullable()
		.optional();

/** Number with at most two decimal places; more are rounded. */
const decimal = (wrong: Problem, min: number, max: number) =>
	z
		.number(say(wrong))
		.min(min, say(wrong))
		.max(max, say(wrong))
		.transform((value) => Math.round(value * 100) / 100);

/** The normalised address, or `null` if it is not a complete `http` or `https` link. */
function webAddress(value: string): string | null {
	// The URL parser would also complete “https:example.org”.
	if (!/^https?:\/\//iu.test(value) || !URL.canParse(value)) return null;
	return new URL(value).href;
}

/** Link to a page. Only `http` and `https`: the app shows it as a link to click. */
const linkSchema = (wrong: Problem, tooLong: Problem) =>
	z
		.string(say(wrong))
		.trim()
		.max(1000, say(tooLong))
		.transform((value, context) => {
			const address = webAddress(value);
			if (address !== null) return address;
			context.addIssue({ code: 'custom', message: englishText(wrong), problem: wrong } as WithProblem as z.core.$ZodRawIssue);
			return z.NEVER;
		})
		.nullable()
		.optional();

/** List of fixed values: without duplicates, in the order in which the app knows them. */
const choices = <const T extends readonly [string, ...string[]]>(values: T, wrong: Problem) =>
	z
		.array(z.enum(values, say(wrong)), say(wrong))
		.max(50, say(wrong))
		.transform((chosen) => values.filter((value) => (chosen as string[]).includes(value)) as T[number][])
		.optional();

const recordId = (wrong: Problem) => z.number(say(wrong)).int(say(wrong)).positive(say(wrong));

/** What an object of details reports: fields it does not know, or that it is none. */
const shape = (notObject: Problem) =>
	say((issue) => (issue.code === 'unrecognized_keys' ? problem('unknownField', issue.keys) : notObject));

const EXPLAINERS_MAX = 50;
/** Checked here and again by the domain, once ids and names are together. */
export const TOO_MANY_EXPLAINERS = problem('explainersTooMany', EXPLAINERS_MAX);

const locationIdField = recordId(problem('chooseLocation'));

const gameObject = z.strictObject(
	{
		title: text(TITLE_MAX, {
			missing: problem('titleMissing'),
			wrong: problem('titleNotText'),
			tooLong: problem('titleTooLong', TITLE_MAX)
		}),
		locationId: locationIdField.optional(),
		locationIds: z
			.array(locationIdField, say(problem('locationsNotList')))
			.min(1, say(problem('locationsEmpty')))
			.max(50, say(problem('locationsTooMany', 50)))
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
			.array(categoryNameSchema, say(problem('categoriesNotList')))
			.max(20, say(problem('categoriesTooMany', 20)))
			.optional(),
		tags: z
			.array(tagNameSchema, say(problem('tagsNotList')))
			.max(20, say(problem('tagsTooMany', 20)))
			.optional(),
		edition: optionalText(100, problem('editionNotText'), problem('editionTooLong', 100)),
		year: whole(problem('year'), 1000, 2100).nullable().optional(),
		description: optionalText(300, problem('descriptionNotText'), problem('descriptionTooLong', 300)),
		minAge: whole(problem('minAge'), 1, 99).nullable().optional(),
		weight: decimal(problem('weight'), 1, 5).nullable().optional(),
		bggRating: decimal(problem('bggRating'), 1, 10).nullable().optional(),
		bggRatedOn: dateSchema.nullable().optional(),
		bggUrl: linkSchema(problem('bggUrl'), problem('bggUrlTooLong', 1000)),
		rulesUrl: linkSchema(problem('rulesUrl'), problem('rulesUrlTooLong', 1000)),
		mode: z.enum(MODES, say(problem('mode', MODES))).nullable().optional(),
		feel: choices(FEELS, problem('feel', FEELS)),
		setupMinutes: whole(problem('setupMinutes'), 0, 600).nullable().optional(),
		explainMinutes: whole(problem('explainMinutes'), 0, 600).nullable().optional(),
		explainerIds: z
			.array(recordId(problem('explainersNotList')), say(problem('explainersNotList')))
			.max(EXPLAINERS_MAX, say(TOO_MANY_EXPLAINERS))
			.transform((ids) => [...new Set(ids)].sort((a, b) => a - b))
			.optional(),
		newExplainers: z
			.array(nameSchema, say(problem('newPlayersNotList')))
			.max(EXPLAINERS_MAX, say(TOO_MANY_EXPLAINERS))
			.optional(),
		note: noteSchema,
		color: whole(problem('color'), 1, 8).nullable().optional(),
		motif: z.enum(MOTIFS, say(problem('motif', MOTIFS))).nullable().optional(),
		playedBefore: z.boolean(say(problem('playedBefore'))).nullable().optional(),
		// The raw list is limited; duplicate entries are dropped, and after that there are at most as many as
		// there are fields that can be estimated.
		estimated: z
			.array(z.enum(ESTIMABLE, say(problem('estimated', ESTIMABLE))), say(problem('estimated', ESTIMABLE)))
			.max(50, say(problem('estimatedTooMany', 50)))
			.transform((fields) => [...new Set(fields)])
			.optional()
	},
	shape(problem('gameNotObject'))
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
	shape(problem('expansionNotObject'))
);

/** Shape and limits of an expansion, shared by form, REST and MCP. */
export const expansionInputSchema: z.ZodType<ExpansionInput> = expansionObject;
export const expansionInputPatchSchema: z.ZodType<Partial<ExpansionInput>> = expansionObject.partial();
/** The object schema behind `expansionInputSchema`, so that other schemas can extend it (MCP tools). */
export const expansionObjectSchema = expansionObject;

const newGameObject = gameObject.extend({
	expansions: z
		.array(expansionObject, say(problem('expansionsNotList')))
		.max(50, say(problem('expansionsTooMany', 50)))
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

/** Like `gameInputSchema`, with `location` (name, matched through `textKey`) instead of `locationId`. */
export const importRowSchema: z.ZodType<ImportRow> = newGameObject
	.omit({ locationId: true, locationIds: true })
	.extend({
		location: text(200, {
			missing: problem('locationNameMissing'),
			wrong: problem('locationNotText'),
			tooLong: problem('locationTooLong', 200)
		})
	});

/** Checked here and again by the domain, once players and guests are together. */
export const TOO_MANY_PLAYERS = problem('playersTooMany', MAX_PLAYERS_PER_PLAY);

const playObject = z.strictObject(
	{
		gameId: recordId(problem('chooseGame')),
		playedOn: dateSchema.optional(),
		locationId: recordId(problem('playLocation')).nullable().optional(),
		locationName: text(200, {
			missing: problem('placeMissing'),
			wrong: problem('placeNotText'),
			tooLong: problem('placeTooLong', 200)
		}).optional(),
		playerIds: z
			.array(recordId(problem('playerNotId')), say(problem('playersNotList')))
			.max(MAX_PLAYERS_PER_PLAY, say(TOO_MANY_PLAYERS))
			.optional(),
		newPlayers: z
			.array(nameSchema, say(problem('newPlayersNotList')))
			.max(MAX_PLAYERS_PER_PLAY, say(TOO_MANY_PLAYERS))
			.optional(),
		guests: z
			.array(nameSchema, say(problem('guestsNotList')))
			.max(MAX_PLAYERS_PER_PLAY, say(TOO_MANY_PLAYERS))
			.optional(),
		expansionIds: z
			.array(recordId(problem('playExpansionsNotList')), say(problem('playExpansionsNotList')))
			.max(50, say(problem('playExpansionsTooMany', 50)))
			.optional(),
		note: noteSchema,
		outcome: z.enum(OUTCOMES, say(problem('outcome', OUTCOMES))).nullable().optional(),
		outcomeReasons: choices(OUTCOME_REASONS, problem('outcomeReasons', OUTCOME_REASONS)),
		winners: z
			.array(nameSchema, say(problem('winnersNotList')))
			.max(MAX_PLAYERS_PER_PLAY, say(TOO_MANY_PLAYERS))
			.optional(),
		won: z.boolean(say(problem('won'))).nullable().optional(),
		requestId: z
			.string(say(problem('requestId')))
			.min(8, say(problem('requestId')))
			.max(100, say(problem('requestId')))
			.optional()
	},
	shape(problem('playNotObject'))
);

/**
 * Shape and limits of a play, shared by form, REST and MCP, just as strict as `gameInputSchema`.
 * Whether game, location and players belong to the account and whether the date is not in the future is
 * checked by the domain.
 */
export const playInputSchema: z.ZodType<PlayInput> = playObject;

/** The object schema behind `playInputSchema`, so that other schemas can extend it (MCP tools). */
export const playObjectSchema = playObject;

/** Like `playInputSchema`, but with all fields optional: what is left of an input with mistakes. */
export const playInputPartialSchema: z.ZodType<Partial<PlayInput>> = playObject.partial();

/** Like `playInputSchema`, but with all fields optional and without `requestId`. */
export const playInputPatchSchema: z.ZodType<PlayPatch> = playObject
	.omit({ requestId: true })
	.partial();

const linkText = (max: number, tooLong: Problem) =>
	z
		.string()
		.trim()
		.max(max, say(tooLong))
		.transform((value) => (isVisible(value) ? value : null));

/** What the form for a link to the shelf sends. Without a visible character a text counts as empty. */
export const linkInputSchema = z.object({
	note: linkText(LINK_NOTE_MAX, problem('linkNoteTooLong', LINK_NOTE_MAX)),
	shownName: linkText(LINK_NAME_MAX, problem('linkNameTooLong', LINK_NAME_MAX)),
	lifetime: z.enum(LINK_LIFETIMES, say(problem('linkLifetime')))
});
