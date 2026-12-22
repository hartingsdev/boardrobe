// What REST and MCP both need: input schemas, short forms and small helpers around the domain logic.
// The domain logic itself checks every input once more; here is only what both interfaces describe in the
// same way.
import { z } from 'zod';
import { todayInBerlin } from '#lib/shared/dates.js';
import { nameSchema } from '#lib/shared/schemas.js';
import type { Game } from '#lib/shared/types.js';
import { problem } from '#lib/texts/problem.js';
import type { Database } from '#lib/server/db.js';
import { DomainError, strict } from '#lib/server/domain/errors.js';
import { publicGame } from '#lib/server/domain/games.js';
import { createLocation, listLocations, type LocationSummary } from '#lib/server/domain/locations.js';
import { createPlayer, listPlayers, type Player } from '#lib/server/domain/players.js';
import { countPlays, listPlays, type Play, type PlayQuery } from '#lib/server/domain/plays.js';
import { statistics, type Statistics } from '#lib/server/domain/stats.js';
import type { Owner } from '#lib/server/scope.js';

const recordId = (message: string) => z.number({ error: message }).int(message).positive(message);

export const gameIdSchema = recordId('Choose a game.');
export const playIdSchema = recordId('Choose a play.');
export const expansionIdSchema = recordId('Choose an expansion.');
export const locationIdSchema = recordId('Choose a location.');

/** Body of `POST /locations` and `POST /players`. */
export const nameBodySchema = strict({ name: nameSchema });

/** Body of `POST /games/:id/restore`: a location, if the game no longer has one. */
export const restoreBodySchema = strict({ locationId: locationIdSchema.optional() });

/**
 * Body of `POST /games/import`: only the shape of the object. The domain logic checks `dryRun` and `rows`
 * itself, also whether they are missing, and reports faulty rows one by one instead of rejecting the
 * whole import.
 */
export const importBodySchema = strict({ dryRun: z.unknown().optional(), rows: z.unknown().optional() });

/** What the domain logic reports for an id that does not exist in the account. */
export const NO_GAME = problem('gameMissing');
export const NO_EXPANSION = problem('expansionMissing');
export const NO_PLAY = problem('playMissing');

/** Lists that set no other limit return this many games: default and maximum. */
export const LIST_LIMIT = { default: 200, max: 500 } as const;

const LIMIT_MESSAGE = `The limit must be a whole number from 1 to ${LIST_LIMIT.max}.`;
export const limitSchema = z
	.number({ error: LIMIT_MESSAGE })
	.int(LIMIT_MESSAGE)
	.min(1, LIMIT_MESSAGE)
	.max(LIST_LIMIT.max, LIMIT_MESSAGE);

/** A game in lists: enough to choose, filter and look up ids, without note, description, links, colour, picture and marks. */
export interface CompactGame {
	id: number;
	title: string;
	locationId: number | null;
	locationIds: number[];
	minPlayers: number | null;
	maxPlayers: number | null;
	bestPlayers: number[];
	poorPlayers: number[];
	minMinutes: number | null;
	maxMinutes: number | null;
	complexity: Game['complexity'];
	weight: number | null;
	categories: string[];
	tags: string[];
	mode: Game['mode'];
	feel: Game['feel'];
	minAge: number | null;
	setupMinutes: number | null;
	explainMinutes: number | null;
	expansions: { id: number; name: string }[];
	motif: Game['motif'];
	playedBefore: boolean | null;
}

export function compactGame(game: Game): CompactGame {
	return {
		id: game.id,
		title: game.title,
		locationId: game.locationId,
		locationIds: game.locationIds,
		minPlayers: game.minPlayers,
		maxPlayers: game.maxPlayers,
		bestPlayers: game.bestPlayers,
		poorPlayers: game.poorPlayers,
		minMinutes: game.minMinutes,
		maxMinutes: game.maxMinutes,
		complexity: game.complexity,
		weight: game.weight,
		categories: game.categories,
		tags: game.tags,
		mode: game.mode,
		feel: game.feel,
		minAge: game.minAge,
		setupMinutes: game.setupMinutes,
		explainMinutes: game.explainMinutes,
		expansions: game.expansions.map(({ id, name }) => ({ id, name })),
		motif: game.motif,
		playedBefore: game.playedBefore
	};
}

/** A game in the statistics: only id, title and location. */
export interface BriefGame {
	id: number;
	title: string;
	locationId: number | null;
}

export const briefGame = (game: Game): BriefGame => ({
	id: game.id,
	title: game.title,
	locationId: game.locationId
});

/** The location that `createLocation` created, in the form of the list. */
export function addLocation(db: Database, owner: Owner, name: string): LocationSummary {
	const id = createLocation(db, owner, name);
	const created = listLocations(db, owner).find((location) => location.id === id);
	if (!created) throw new DomainError('not_found', problem('locationMissing'));
	return created;
}

/** The player that `createPlayer` created, in the form of the list. */
export function addPlayer(db: Database, owner: Owner, name: string): Player {
	const id = createPlayer(db, owner, name);
	const created = listPlayers(db, owner).find((player) => player.id === id);
	if (!created) throw new DomainError('not_found', problem('playerMissing'));
	return created;
}

/**
 * The statistics as REST returns them: every game in the form of the game lists (`publicGame`), so with
 * `hasImage` instead of the identifier of the picture. That identifier is only of use with the session of
 * the web interface and does not belong in the API.
 */
export function publicStatistics({ mostPlayed, longestAgo, neverPlayed, noPlayYet, wins }: Statistics) {
	return {
		mostPlayed: mostPlayed.map((entry) => ({ ...entry, game: publicGame(entry.game) })),
		longestAgo: longestAgo.map((entry) => ({ ...entry, game: publicGame(entry.game) })),
		neverPlayed: neverPlayed.map(publicGame),
		noPlayYet: noPlayYet.map(publicGame),
		wins
	};
}

/** The statistics for today (Berlin), including the day. */
export function statisticsToday(
	db: Database,
	owner: Owner,
	now: Date
): Statistics & { today: string } {
	const today = todayInBerlin(now);
	return { today, ...statistics(db, owner, today) };
}

/** The plays matching the filters and, in `total`, the number of all matches even if `limit` shortens the list. */
export function playsPage(
	db: Database,
	owner: Owner,
	filters: PlayQuery
): { plays: Play[]; total: number } {
	// One transaction, so that list and number see the same state.
	return db.transaction(() => ({
		plays: listPlays(db, owner, filters),
		total: countPlays(db, owner, filters)
	}))();
}
