import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import {
	CallToolRequestSchema,
	ListToolsRequestSchema,
	type CallToolResult,
	type Tool as ProtocolTool
} from '@modelcontextprotocol/sdk/types.js';
import { z } from 'zod';
import { COLOR_NAMES } from '#lib/shared/poster-source.js';
import {
	expansionObjectSchema,
	gameObjectSchema,
	importRowSchema,
	newGameObjectSchema,
	playObjectSchema
} from '#lib/shared/schemas.js';
import { ESTIMABLE, FEELS, MODES, OUTCOME_REASONS } from '#lib/shared/types.js';
import type { Caller } from '#lib/server/auth/bearer.js';
import type { Config } from '#lib/server/config.js';
import type { Database } from '#lib/server/db.js';
import { DomainError, parseInput, strict } from '#lib/server/domain/errors.js';
import {
	archiveGame,
	createGame,
	findGames,
	gameSearchSchema,
	getGame,
	publicGame,
	playedBeforeSchema,
	restoreGame,
	setPlayedBefore,
	updateGame
} from '#lib/server/domain/games.js';
import { CATEGORIES, TAGS, listLabels } from '#lib/server/domain/labels.js';
import { createExpansion, deleteExpansion, updateExpansion } from '#lib/server/domain/expansions.js';
import { importGames } from '#lib/server/domain/import.js';
import { listLocations } from '#lib/server/domain/locations.js';
import { formerPlayers, listPlayers } from '#lib/server/domain/players.js';
import { createPlay, deletePlay, playListSchema, updatePlay } from '#lib/server/domain/plays.js';
import {
	LIST_LIMIT,
	addLocation,
	addPlayer,
	briefGame,
	compactGame,
	expansionIdSchema,
	gameIdSchema,
	limitSchema,
	nameBodySchema,
	playIdSchema,
	playsPage,
	restoreBodySchema,
	statisticsToday
} from '#lib/server/operations.js';
import type { Owner } from '#lib/server/scope.js';
import { APP_VERSION } from '#lib/server/version.js';

// The inputs of the tools have the same field names as the body of the REST API and come from the same
// schemas.

/** What the answer to “How was it today?” means; part of the descriptions of the tools for plays. */
const OUTCOME =
	'outcome says how this one play went, one answer for the whole table (great, okay or didnt_fit); it is not a rating of the game, which may go well with another group or number of players. ' +
	`outcomeReasons says why it did not fit, several are possible and only together with didnt_fit: ${OUTCOME_REASONS.join(', ')}. `;
const OUTCOME_ONLY_TOLD =
	'Enter outcome and outcomeReasons only if the user told you how it went; never conclude them from the note or anything else, otherwise leave them out. ';

/** Who won; part of the descriptions of the tools for plays. */
const WINNERS =
	'winners says who won: names of people of this play, guests included, several for a team or a tie. A game whose mode is cooperative has no winners: there won says whether everybody won (true) or lost (false) together. ';
const WINNERS_ONLY_TOLD =
	'Enter winners and won only if the user told you who won or how it ended; never conclude them from the note or anything else, otherwise leave them out, which means not recorded. ';

/**
 * What `minPlayers`/`maxPlayers` and the two lists of recommended player counts mean; it is part of the
 * description of `create_game`, and the other tools refer to it. The example appears only here.
 */
const PLAYER_LISTS =
	'minPlayers and maxPlayers are the number of players the box allows. bestPlayers and poorPlayers, in contrast, say how well the game works: ' +
	'bestPlayers are the player counts it works best with, poorPlayers those it does not work so well with (each a list of whole numbers). ' +
	'Example: a game for 2 to 5 players that is best with three or four and not convincing with two has minPlayers 2, maxPlayers 5, bestPlayers [3, 4], poorPlayers [2]. ' +
	'No number may be in both lists, and all numbers must lie within minPlayers to maxPlayers as far as both are known. ' +
	'Fill in the two lists only as far as you know the game, and name them in estimated if you estimated them. ';

/** How categories and tags are used; applies to all tools that set them. */
const LABELS =
	'categories and tags are names from two lists of the user, several are possible in each. categories say in broad terms what kind of game it is (for example Family, Strategy, Party); tags hold everything else worth finding again, such as mechanics and theme (for example Drafting, Card game, Ancient world). ' +
	'Call list_categories and list_tags first and use the existing ones, in their spelling. A name that is not in the list yet is added to it when the game is saved: do that only if none of the existing ones fits, and do not add a second one that means the same in another language. ';

/** What the further details mean, above all the fixed values; stands in full in `create_game` and `import_games`. */
const DETAILS =
	'Further details, all optional: edition and year describe the edition in the box; description says in one sentence what the game is about; minAge is the minimum age. ' +
	'weight is the complexity as a number from 1 to 5, as on BoardGameGeek; complexity then follows from it (light below 2, medium below 3, heavy from 3), so leave complexity out. ' +
	'bggRating is the rating on BoardGameGeek (1 to 10) and bggRatedOn the day you looked it up (YYYY-MM-DD, today if not given; only together with a rating); give a rating only if you looked it up, never from memory. ' +
	`mode is one of ${MODES.join(', ')} (teams: teams against each other). ` +
	`feel says what it is like to play, several are possible: ${FEELS.join(', ')} (sociable: people talk and laugh a lot; thinky: needs concentration; relaxed: easy-going, little pressure; tense: exciting to the end). ` +
	'setupMinutes is the time to set up, explainMinutes the time to explain the rules to new players, explainerIds the players who can explain them (ids from list_players) and newExplainers names for the same list (known ones are matched, unknown ones are created as players); give them only if the user told you. ';

/** The rule about links; applies to all tools that set them. */
const LINKS =
	'bggUrl is the link to the page of the game on BoardGameGeek, rulesUrl the link to the rules, preferably in the language of the box. ' +
	'Enter a link only if you found it and opened it and it belongs to this game and edition; never guess or construct one, leave it out instead. ';

/** What belongs in an expansion; applies to all tools that set one. */
const EXPANSIONS =
	'Expansions are entries of their own at their game, not games and not text in the note. Each has name (without the title of the game), year, rulesUrl (link to its rules) and what it changes: ' +
	'minPlayers, maxPlayers, minMinutes and maxMinutes are the number of players and the playing time with this expansion; leave them out if nothing changes or you do not know. ' +
	'Enter only expansions the user owns. ';

/** Request to choose the motif; applies to all tools that set it. */
const MOTIF =
	'motif determines the drawing on the poster of the game: choose the motif that best fits the theme of the game, and leave it out if none fits; it does not belong in estimated. ';

/** What the colour numbers mean; applies to the same tools. */
const COLOR =
	`color is the colour set of the poster: ${COLOR_NAMES.map((name, index) => `${index + 1} ${name}`).join(', ')}. Without color the app chooses one that suits the motif. `;

/** Goes into every tool that writes to a game named by its id: a similar title may be another game. */
const RIGHT_GAME =
	'If you found the game with search_games and the answer said onlySimilar: true, make sure that it is the right one before you call this: ask the user. ';

/** How people who are not regular players are named; applies to both tools for plays. */
const GUESTS =
	'Everybody else belongs in guests: a list of names, for example ["Jonas"]. For somebody whose name you don’t know, use a description such as “Friend of Ben”. Guests belong only to this play and count as players; a name that belongs to a known player means that player. ' +
	'Use newPlayers (names) only if the user wants somebody to become a regular player: it adds them to the list. ';

interface ToolContext {
	db: Database;
	owner: Owner;
	readOnly: boolean;
	now: Date;
}

interface ToolDefinition<Schema extends z.ZodType> {
	name: string;
	title: string;
	description: string;
	/** Checks the arguments and describes them in the JSON schema. */
	input: Schema;
	/** Describes the arguments in the JSON schema more precisely where `input` deliberately checks less strictly. */
	listing?: z.ZodType;
	/** Changes data: read-only access neither sees nor can use the tool. */
	write: boolean;
	destructive?: boolean;
	idempotent?: boolean;
	run: (args: z.output<Schema>, context: ToolContext) => object;
}

type Tool = ToolDefinition<z.ZodType>;

const tool = <Schema extends z.ZodType>(definition: ToolDefinition<Schema>): Tool =>
	definition as unknown as Tool;

const dryRunMessage = 'dryRun must be true or false.';
const rowsMessage = 'The games must be given as a list.';

const TOOLS: Tool[] = [
	tool({
		name: 'check_connection',
		title: 'Check connection',
		description:
			'Checks whether the connection to Boardrobe, the board game app, works and whether this access may write. Answer: ok and canWrite.',
		input: strict({}),
		write: false,
		run: (_args, { readOnly }) => ({ ok: true, canWrite: !readOnly })
	}),

	tool({
		name: 'search_games',
		title: 'Search games',
		description:
			'Searches the games on the shelf, or the archived ones with archived: true. All filters are optional and apply together: ' +
			'text (title, see below), locationId, players (games that suit this number of players), maxMinutes (at most this long), ' +
			'complexity (light, medium, heavy) category and tag (each the whole name of one). Filtering by players or maxMinutes leaves out games for which ' +
			'that detail is missing; players goes by the allowed number of players of the game itself (minPlayers, maxPlayers), not by expansions and not by bestPlayers and poorPlayers. ' +
			'text finds the titles that contain it. If none does, it finds similar ones instead, despite typing mistakes, missing accents, other punctuation or another order of the words, and the answer says onlySimilar: true, best match first. ' +
			'A similar title may belong to another game: do not change, archive or log a play for such a game before you have checked that it is the right one, and ask the user if in doubt; nor conclude that the user owns the game you searched for. ' +
			'onlySimilar: false means that the titles contain the text, or that nothing was found; without text it is left out. A game that the other filters hide still counts as found, so repeat the search without them before you say that a game is missing. ' +
			'The answer contains compact games (of the expansions only id and name, without note, description, edition, rating, links, explainerIds, colour and estimated) and, in total, the number of all matches; ' +
			`limit caps the list (default ${LIST_LIMIT.default}, at most ${LIST_LIMIT.max}). get_game returns everything about a game.`,
		input: gameSearchSchema.extend({ limit: limitSchema.optional() }),
		write: false,
		run: ({ limit, ...filters }, { db, owner }) => {
			const { games, onlySimilar } = findGames(db, owner, filters);
			return {
				...(filters.text === undefined ? {} : { onlySimilar }),
				total: games.length,
				games: games.slice(0, limit ?? LIST_LIMIT.default).map(compactGame)
			};
		}
	}),

	tool({
		name: 'get_game',
		title: 'Get game',
		description:
			'Returns all details of a game: location, number of players (minPlayers, maxPlayers), the recommended player counts (bestPlayers, poorPlayers), playing time, complexity (and as a number in weight), categories, tags, mode, feel, edition, year, description, minAge, ' +
			'the BoardGameGeek rating with the day it was looked up, links, setupMinutes, explainMinutes, explainerIds (players who can explain the rules, see list_players), expansions with what they change, note, colour, motif, ' +
			'playedBefore and, in estimated, the fields that are estimated and do not come from a person.',
		input: strict({ id: gameIdSchema }),
		write: false,
		run: ({ id }, { db, owner }) => publicGame(getGame(db, owner, id))
	}),

	tool({
		name: 'create_game',
		title: 'Create game',
		description:
			'Creates a game at a location (locationId from list_locations or create_location), or at several with locationIds if the user keeps it in more than one place. ' +
			'Only title and a location are required. Enter only what you know. If you estimated a detail, ' +
			`name its field in estimated (${ESTIMABLE.join(', ')}); ` +
			'that way it stays visible what does not come from the box or from the user. ' +
			PLAYER_LISTS +
			LABELS +
			DETAILS +
			LINKS +
			EXPANSIONS +
			'Give them in expansions. ' +
			MOTIF +
			COLOR +
			'playedBefore says whether the game was already played before the app came into use. import_games creates several games at once.',
		input: newGameObjectSchema,
		write: true,
		destructive: false,
		run: (args, { db, owner }) => publicGame(createGame(db, owner, args))
	}),

	tool({
		name: 'update_game',
		title: 'Change or move game',
		description:
			'Changes the given details of a game; everything else stays. ' +
			RIGHT_GAME +
			'With locationId you move the game to that location alone; locationIds is the complete new list if it is kept in several places. ' +
			'Setting a field to null empties it (for example minPlayers, complexity, weight, bggUrl, note). ' +
			'Exceptions: title, locationId and locationIds cannot be emptied, lists (categories, tags, bestPlayers, poorPlayers, feel, explainerIds) are emptied with [], and estimated is a list (see below). ' +
			'The lists bestPlayers (best with) and poorPlayers (not great with) say how well the game works with which number of players, whereas minPlayers and maxPlayers say what the box allows; the example is in create_game. ' +
			'Fill them in only as far as you know the game. No number may be in both lists, and all must lie within the number of players; if necessary, change the number of players together with the lists. ' +
			'If you give categories or tags, they are the complete new list. ' +
			LABELS +
			'The further details and the fixed values of mode and feel are explained in create_game. While weight is known, complexity follows from it and cannot be changed on its own. ' +
			'explainerIds and newExplainers together are the complete new list of those who can explain the game. ' +
			'A new bggRating without bggRatedOn counts as looked up today. ' +
			LINKS +
			MOTIF +
			COLOR +
			'About estimated: name the changed fields there that you estimated, including bestPlayers and poorPlayers. ' +
			`If the request changes fields that can be estimated (${ESTIMABLE.join(', ')}), estimated applies only to those; ` +
			'the marks on the other fields stay. If it changes none of them, estimated replaces the whole list: ' +
			'with estimated: [] you confirm all estimates, for example when the user says that they are right. ' +
			'Expansions are changed with add_expansion, update_expansion and delete_expansion. ' +
			'Archived games cannot be moved; restore them with restore_game and a location.',
		input: gameObjectSchema.partial().extend({ id: gameIdSchema }),
		write: true,
		destructive: true,
		run: ({ id, ...patch }, { db, owner }) => publicGame(updateGame(db, owner, id, patch))
	}),

	tool({
		name: 'add_expansion',
		title: 'Add expansion',
		description:
			'Adds an expansion to a game (gameId from search_games). Only gameId and name are required; a name exists only once per game. ' +
			RIGHT_GAME +
			EXPANSIONS +
			'Enter a link only if you found it and opened it and it belongs to this expansion; never guess or construct one, leave it out instead.',
		input: expansionObjectSchema.extend({ gameId: gameIdSchema }),
		write: true,
		destructive: false,
		run: ({ gameId, ...input }, { db, owner }) => createExpansion(db, owner, gameId, input)
	}),

	tool({
		name: 'update_expansion',
		title: 'Change expansion',
		description:
			'Changes the given details of an expansion (id from get_game); everything else stays, and null empties a field except name. ' +
			'A new name also applies to the plays in which the expansion was used. ' +
			EXPANSIONS +
			'Enter a link only if you found it and opened it; never guess or construct one.',
		input: expansionObjectSchema.partial().extend({ id: expansionIdSchema }),
		write: true,
		destructive: true,
		run: ({ id, ...patch }, { db, owner }) => updateExpansion(db, owner, id, patch)
	}),

	tool({
		name: 'delete_expansion',
		title: 'Delete expansion',
		description:
			'Deletes an expansion from its game for good; plays in which it was used keep its name. ' +
			'This cannot be undone; ask the user first unless they have explicitly requested it.',
		input: strict({ id: expansionIdSchema }),
		write: true,
		destructive: true,
		run: ({ id }, { db, owner }) => {
			deleteExpansion(db, owner, id);
			return { deleted: true, id };
		}
	}),

	tool({
		name: 'archive_game',
		title: 'Archive game',
		description:
			'Puts a game into the archive. It keeps its location but is no longer on the shelf there and no longer counts in gameCount; its plays stay. ' +
			'Only when the location is deleted in the app does an archived game no longer have one. ' +
			'With restore_game you bring it back. A game can be deleted for good only in the app. ' +
			RIGHT_GAME.trim(),
		input: strict({ id: gameIdSchema }),
		write: true,
		destructive: true,
		idempotent: true,
		run: ({ id }, { db, owner }) => publicGame(archiveGame(db, owner, id))
	}),

	tool({
		name: 'restore_game',
		title: 'Restore game',
		description:
			'Brings an archived game back to the shelf: without locationId to its old location or locations, with locationId to that one alone. ' +
			'If the game no longer has a location because it was deleted, locationId is required. A game on the shelf stays where it is. ' +
			RIGHT_GAME.trim(),
		input: restoreBodySchema.extend({ id: gameIdSchema }),
		write: true,
		destructive: false,
		idempotent: true,
		run: ({ id, locationId }, { db, owner }) => publicGame(restoreGame(db, owner, id, locationId))
	}),

	tool({
		name: 'set_played_before',
		title: 'Set played before',
		description:
			'Sets for up to 200 games at once whether they were already played before the app came into use: value true (yes), false (no) or null (unknown). ' +
			'All or nothing: if one of the games does not exist in this collection, none is changed. Answer: updated, the number of changed games. ' +
			RIGHT_GAME.trim(),
		input: playedBeforeSchema,
		write: true,
		destructive: true,
		idempotent: true,
		run: ({ ids, value }, { db, owner }) => ({
			updated: setPlayedBefore(db, owner, ids, value)
		})
	}),

	tool({
		name: 'import_games',
		title: 'Import games in bulk',
		description:
			'Creates up to 200 games at once, for example from a photo of the shelf. Steps: ' +
			'1. Read the titles from the photo and ask for the location if it is not clear; the location must already exist (list_locations, create_location). ' +
			'2. Add number of players (minPlayers, maxPlayers), recommended player counts (bestPlayers: best with, poorPlayers: not great with, each a list of player counts within the number of players; an example is in create_game), playing time, complexity, categories, tags and the further details only as far as you know them, ' +
			'and name every field you estimated in estimated of that row. ' +
			LABELS +
			DETAILS +
			LINKS +
			EXPANSIONS +
			'An expansion on the photo belongs in expansions of the row of its game; if the game is already in the app, use add_expansion instead. ' +
			MOTIF +
			COLOR +
			'3. First call the tool as a dry run (dryRun is true by default, nothing is saved) and show the user the list. ' +
			'4. Import only after the user has agreed, with dryRun: false. ' +
			'Every row has location, the name of the location (not its id), and otherwise the same details as create_game. ' +
			'Go through the result row by row: every row has a status. created means created, ' +
			'created_elsewhere created although the title already exists at another location, duplicate skipped because the game already exists, ' +
			'error skipped, and message gives the reason. Every valid row is saved, even if other rows fail. ' +
			'index is the position of the row in your list (starting at 0), gameId the id of the new game, only in a real run. ' +
			'A call may be at most about 500 KB in size: keep notes short or split very large lists.',
		input: strict({
			dryRun: z.boolean({ error: dryRunMessage }).default(true),
			rows: z.array(z.unknown(), { error: rowsMessage })
		}),
		listing: strict({
			dryRun: z.boolean({ error: dryRunMessage }).default(true),
			rows: z.array(importRowSchema, { error: rowsMessage }).max(200)
		}),
		write: true,
		destructive: false,
		run: ({ dryRun, rows }, { db, owner }) => importGames(db, owner, rows, dryRun)
	}),

	tool({
		name: 'list_locations',
		title: 'List locations',
		description:
			'Lists the locations (shelves, rooms) with id, name, isMain (main location) and gameCount (games on the shelf, without archived ones).',
		input: strict({}),
		write: false,
		run: (_args, { db, owner }) => ({ locations: listLocations(db, owner) })
	}),

	tool({
		name: 'create_location',
		title: 'Create location',
		description:
			'Creates a location. The first location becomes the main location. If the name already exists (regardless of upper and lower case), that is an error.',
		input: nameBodySchema,
		write: true,
		destructive: false,
		run: ({ name }, { db, owner }) => addLocation(db, owner, name)
	}),

	tool({
		name: 'list_categories',
		title: 'List categories',
		description:
			'Lists the user’s categories with id, name and gameCount (games that have it, including archived ones), sorted by name. ' +
			'Call it before you give a game categories. The user renames, merges and deletes them in the app under “My stuff”.',
		input: strict({}),
		write: false,
		run: (_args, { db, owner }) => ({ categories: listLabels(CATEGORIES, db, owner) })
	}),

	tool({
		name: 'list_tags',
		title: 'List tags',
		description:
			'Lists the user’s tags with id, name and gameCount (games that have it, including archived ones), sorted by name. ' +
			'Call it before you give a game tags. The user renames, merges and deletes them in the app under “My stuff”.',
		input: strict({}),
		write: false,
		run: (_args, { db, owner }) => ({ tags: listLabels(TAGS, db, owner) })
	}),

	tool({
		name: 'list_players',
		title: 'List players',
		description: 
			'Lists the regular players (people) with id and name, sorted by name. former are those who were taken off the list in the app but still appear in plays or can explain a game; do not offer them for new plays. ' +
			'Guests of a single play are only in that play.',
		input: strict({}),
		write: false,
		run: (_args, { db, owner }) => ({
			players: listPlayers(db, owner),
			former: formerPlayers(db, owner)
		})
	}),

	tool({
		name: 'create_player',
		title: 'Create player',
		description:
			'Creates a regular player (a person who plays often). If the name is already on the list (regardless of upper and lower case), that is an error; somebody who was taken off the list comes back to it. ' +
			'For people who only joined one play, use guests in log_play instead.',
		input: nameBodySchema,
		write: true,
		destructive: false,
		run: ({ name }, { db, owner }) => addPlayer(db, owner, name)
	}),

	tool({
		name: 'list_plays',
		title: 'List plays',
		description:
			'Lists plays (games that were played on a certain day), newest first. Filters (all optional): gameId, from and to (days YYYY-MM-DD, inclusive) and limit ' +
			'(default 100, at most 500). Every play gives game, day, location (locationId and locationName, recorded when the play was logged), players, guests (people who only joined this play; they count as players), expansions that were used (id is null for one deleted since), note, outcome, outcomeReasons, winners and won. ' +
			OUTCOME +
			'outcome is null if nobody answered, which says nothing about the play. ' +
			WINNERS +
			'If winners is empty and won is null, the result was not recorded; that does not mean that anybody lost. ' +
			'total is the number of all plays that match the filters; if it is larger than the list, limit has shortened the list.',
		input: playListSchema,
		write: false,
		run: (filters, { db, owner }) => playsPage(db, owner, filters)
	}),

	tool({
		name: 'log_play',
		title: 'Log a play',
		description:
			'Logs a play. Only gameId is required. ' +
			RIGHT_GAME +
			'playedOn (YYYY-MM-DD, not in the future) is today if not given, ' +
			'locationId the first location of the game if not given (null: none). If the game was played somewhere else, for example taken along to friends, give the place as locationName instead. Name the regular players with playerIds. ' +
			GUESTS +
			'Name the expansions that were used with expansionIds (ids from the game). ' +
			OUTCOME +
			OUTCOME_ONLY_TOLD +
			WINNERS +
			WINNERS_ONLY_TOLD +
			'Always send a requestId (8 to 100 characters, for example a random UUID): ' +
			'if you repeat the call with the same requestId, for example after the connection broke off, it returns the same play ' +
			'instead of logging a second one.',
		input: playObjectSchema,
		write: true,
		destructive: false,
		run: (args, { db, owner, now }) => createPlay(db, owner, args, now)
	}),

	tool({
		name: 'update_play',
		title: 'Change play',
		description:
			'Changes the given details of a play (gameId, playedOn, locationId, locationName, playerIds, newPlayers, guests, expansionIds, note, outcome, outcomeReasons, winners, won); everything else stays. ' +
			RIGHT_GAME +
			'Give locationId, or locationName for a place that is not one of the locations, only if the place should change, otherwise leave it out; locationId: null empties the place together with its recorded name. ' +
			'If you give playerIds or newPlayers, the two together are the complete new list of players; playerIds: [] removes all of them. guests is the complete new list of guests; without it they stay, but a guest who is now a player of this play is no longer a guest and keeps the win. ' +
			GUESTS +
			'expansionIds is the complete new list of expansions and has to fit the game; if you change the game without it, the play has none. ' +
			'note: null empties the note. ' +
			OUTCOME +
			OUTCOME_ONLY_TOLD +
			'outcomeReasons is the complete new list; outcome: null removes the answer, and the reasons go away as soon as outcome is no longer didnt_fit. ' +
			WINNERS +
			WINNERS_ONLY_TOLD +
			'winners is the complete new list; winners: [] or won: null removes the result. Whoever is taken off the play is no longer a winner, and a different game drops a result that does not fit its mode.',
		input: playObjectSchema.omit({ requestId: true }).partial().extend({ id: playIdSchema }),
		write: true,
		destructive: true,
		run: ({ id, ...patch }, { db, owner, now }) => updatePlay(db, owner, id, patch, now)
	}),

	tool({
		name: 'delete_play',
		title: 'Delete play',
		description:
			'Deletes a play for good. This cannot be undone; ask the user first unless they have explicitly requested it.',
		input: strict({ id: playIdSchema }),
		write: true,
		destructive: true,
		run: ({ id }, { db, owner }) => {
			deletePlay(db, owner, id);
			return { deleted: true, id };
		}
	}),

	tool({
		name: 'get_stats',
		title: 'Get stats',
		description:
			'Returns the statistics with all lists: mostPlayed (games with plays by number, with rank and count, including archived ones), ' +
			'longestAgo (games on the shelf whose last play is longest ago, with lastPlayed, days and rank), ' +
			'neverPlayed (games on the shelf without a play that were not played before either), noPlayYet (games on the shelf without a play ' +
			'for which “played before” is yes or unknown) and wins (regular players by name, not a ranking: won is how many plays they won, plays how many of their plays have a recorded result; a cooperative game counts for everybody who played). The games in them are brief (id, title, locationId). ' +
			`totals says how many entries each list has in full; limit shortens every list (default ${LIST_LIMIT.default}, at most ${LIST_LIMIT.max}).`,
		input: strict({ limit: limitSchema.optional() }),
		write: false,
		run: ({ limit }, { db, owner, now }) => {
			const stats = statisticsToday(db, owner, now);
			const size = limit ?? LIST_LIMIT.default;
			const withBrief = <T extends { game: Parameters<typeof briefGame>[0] }>(entries: T[]) =>
				entries.slice(0, size).map(({ game, ...rest }) => ({ game: briefGame(game), ...rest }));
			return {
				today: stats.today,
				totals: {
					mostPlayed: stats.mostPlayed.length,
					longestAgo: stats.longestAgo.length,
					neverPlayed: stats.neverPlayed.length,
					noPlayYet: stats.noPlayYet.length,
					wins: stats.wins.length
				},
				mostPlayed: withBrief(stats.mostPlayed),
				longestAgo: withBrief(stats.longestAgo),
				neverPlayed: stats.neverPlayed.slice(0, size).map(briefGame),
				noPlayYet: stats.noPlayYet.slice(0, size).map(briefGame),
				wins: stats.wins.slice(0, size)
			};
		}
	})
];

const WRITE_TOOLS = new Set(TOOLS.filter((entry) => entry.write).map((entry) => entry.name));

let protocolTools: Map<string, ProtocolTool> | undefined;

/** The tools in the form of the protocol; the JSON schema is built once and applies to all. */
function describeTools(): Map<string, ProtocolTool> {
	protocolTools ??= new Map(
		TOOLS.map((entry): [string, ProtocolTool] => [
			entry.name,
			{
				name: entry.name,
				title: entry.title,
				description: entry.description,
				inputSchema: z.toJSONSchema(entry.listing ?? entry.input, {
					io: 'input',
					target: 'draft-7'
				}) as ProtocolTool['inputSchema'],
				annotations: {
					readOnlyHint: !entry.write,
					...(entry.write ? { destructiveHint: entry.destructive ?? false } : {}),
					...(entry.idempotent ? { idempotentHint: true } : {}),
					openWorldHint: false
				}
			}
		])
	);
	return protocolTools;
}

const answer = (value: object): CallToolResult => ({
	content: [{ type: 'text', text: JSON.stringify(value) }],
	structuredContent: value as Record<string, unknown>
});

const failed = (message: string): CallToolResult => ({
	content: [{ type: 'text', text: message }],
	isError: true
});

/** Calls a tool. Every error becomes a tool result with `isError`, not a protocol error. */
function callTool(name: string, args: unknown, context: ToolContext): CallToolResult {
	const entry = TOOLS.find((candidate) => candidate.name === name);
	if (!entry) return failed(`This tool doesn’t exist: ${name}.`);
	if (entry.write && context.readOnly) {
		console.info(`mcp ${name} read_only`);
		return failed(
			`This key is read-only. The tool ${name} changes data and is therefore not available.`
		);
	}
	try {
		const result = answer(entry.run(parseInput(entry.input, args ?? {}), context));
		console.info(`mcp ${name}`);
		return result;
	} catch (thrown) {
		if (thrown instanceof DomainError) {
			console.info(`mcp ${name} ${thrown.code}`);
			return failed(thrown.field ? `${thrown.message} (Field: ${thrown.field})` : thrown.message);
		}
		// Messages of unexpected errors can contain names and notes: only the name is logged.
		console.error(`mcp ${name} internal ${thrown instanceof Error ? thrown.name : 'Unknown'}`);
		return failed('Something went wrong. Please try again later.');
	}
}

/**
 * The MCP server for exactly one request of `caller`. Read-only access sees only the reading tools. The
 * server handles the tools itself instead of through the SDK's `registerTool`: that way invalid input and
 * a forbidden call also give our own messages, and an unexpected exception reveals no details.
 */
export function buildMcpServer(db: Database, _config: Config, caller: Caller): McpServer {
	const server = new McpServer({ name: 'boardrobe', title: 'Boardrobe', version: APP_VERSION });
	server.server.registerCapabilities({ tools: {} });

	const visible = [...describeTools().values()].filter(
		(entry) => !caller.readOnly || !WRITE_TOOLS.has(entry.name)
	);
	server.server.setRequestHandler(ListToolsRequestSchema, () => ({ tools: visible }));
	server.server.setRequestHandler(CallToolRequestSchema, ({ params }) =>
		callTool(params.name, params.arguments, {
			db,
			owner: caller.owner,
			readOnly: caller.readOnly,
			now: new Date()
		})
	);
	return server;
}
