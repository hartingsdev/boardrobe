import { z } from 'zod';
import { todayInBerlin } from '#lib/shared/dates.js';
import { TOO_MANY_PLAYERS, dateSchema, playInputPartialSchema,
	playInputPatchSchema, playInputSchema } from '#lib/shared/schemas.js';
import {
	MAX_PLAYERS_PER_PLAY,
	textKey,
	type Mode,
	type Outcome,
	type OutcomeReason,
	type Play,
	type PlayInput,
	type PlayPatch
} from '#lib/shared/types.js';
import { compareNames } from '#lib/texts/formats.js';
import { problem } from '#lib/texts/problem.js';
import type { Database } from '#lib/server/db.js';
import { DomainError, parseInput, strictFilters } from '#lib/server/domain/errors.js';
import { requireLocation } from '#lib/server/domain/locations.js';
import { dropDoubleGuests, playerByName, resolvePlayers, setRegular } from '#lib/server/domain/players.js';
import { accountOf, type Owner } from '#lib/server/scope.js';

export type { Play, PlayInput, PlayPatch };

interface PlayRow {
	id: number;
	gameId: number;
	title: string;
	playedOn: string;
	locationId: number | null;
	locationName: string | null;
	note: string | null;
	outcome: Outcome | null;
	/** JSON */
	outcomeReasons: string;
	won: number | null;
}

const SELECT = `SELECT p.id, p.game_id AS gameId, g.title, p.played_on AS playedOn,
	p.location_id AS locationId, p.location_name AS locationName, p.note,
	p.outcome, p.outcome_reasons AS outcomeReasons, p.won
	FROM plays p JOIN games g ON g.id = p.game_id AND g.account_id = p.account_id`;

const NEWEST_FIRST = 'ORDER BY p.played_on DESC, p.created_at DESC, p.id DESC';

/** Adds players and expansions, both sorted by name, and the guests in the order in which they were named. */
function withDetails(db: Database, owner: Owner, rows: PlayRow[]): Play[] {
	if (rows.length === 0) return [];
	const links = db
		.prepare(
			`SELECT pp.play_id AS playId, pl.id, pl.name, pp.won
			 FROM play_players pp JOIN players pl ON pl.id = pp.player_id AND pl.account_id = ?
			 WHERE pp.play_id IN (SELECT value FROM json_each(?))`
		)
		.all(accountOf(owner), JSON.stringify(rows.map((row) => row.id))) as {
		playId: number;
		id: number;
		name: string;
		won: number;
	}[];
	links.sort((a, b) => compareNames(a.name, b.name) || a.id - b.id);
	// Appends in place: a play can have hundreds of people, too many to copy the list for each of them.
	const add = <T>(lists: Map<number, T[]>, playId: number, entry: T) => {
		const list = lists.get(playId);
		if (list) list.push(entry);
		else lists.set(playId, [entry]);
	};
	const byPlay = new Map<number, Play['players']>();
	const winners = new Map<number, string[]>();
	const won = (playId: number, name: string) => add(winners, playId, name);
	const visitors = db
		.prepare(
			`SELECT pg.play_id AS playId, pg.id, pg.name, pg.won
			 FROM play_guests pg JOIN plays p ON p.id = pg.play_id AND p.account_id = ?
			 WHERE pg.play_id IN (SELECT value FROM json_each(?)) ORDER BY pg.id`
		)
		.all(accountOf(owner), JSON.stringify(rows.map((row) => row.id))) as {
		playId: number;
		id: number;
		name: string;
		won: number;
	}[];
	// Plays stored earlier can contain somebody as player and as guest. That is one person, the player, who also has
	// the win of the guest. The next change of the play puts it right in the database (`dropDoubleGuests`).
	const person = (playId: number, name: string) => `${playId} ${textKey(name)}`;
	const guestsWon = new Set(visitors.filter((guest) => guest.won).map(({ playId, name }) => person(playId, name)));
	const seated = new Set<string>();
	for (const { playId, id, name, won: winner } of links) {
		add(byPlay, playId, { id, name });
		seated.add(person(playId, name));
		if (winner || guestsWon.has(person(playId, name))) won(playId, name);
	}
	const guests = new Map<number, Play['guests']>();
	for (const { playId, id, name, won: winner } of visitors) {
		if (seated.has(person(playId, name))) continue;
		add(guests, playId, { id, name });
		if (winner) won(playId, name);
	}
	const used = db
		.prepare(
			`SELECT pe.play_id AS playId, pe.expansion_id AS id, pe.name
			 FROM play_expansions pe JOIN plays p ON p.id = pe.play_id AND p.account_id = ?
			 WHERE pe.play_id IN (SELECT value FROM json_each(?)) ORDER BY pe.id`
		)
		.all(accountOf(owner), JSON.stringify(rows.map((row) => row.id))) as {
		playId: number;
		id: number | null;
		name: string;
	}[];
	const expansions = new Map<number, Play['expansions']>();
	for (const { playId, id, name } of used) add(expansions, playId, { id, name });
	return rows.map((row) => ({
		id: row.id,
		game: { id: row.gameId, title: row.title },
		playedOn: row.playedOn,
		locationId: row.locationId,
		locationName: row.locationName,
		players: byPlay.get(row.id) ?? [],
		guests: guests.get(row.id) ?? [],
		expansions: (expansions.get(row.id) ?? []).sort((a, b) => compareNames(a.name, b.name)),
		note: row.note,
		outcome: row.outcome,
		outcomeReasons: JSON.parse(row.outcomeReasons),
		winners: winners.get(row.id) ?? [],
		won: row.won === null ? null : row.won === 1
	}));
}

/** The play with this id in the account. */
export function getPlay(db: Database, owner: Owner, id: number): Play {
	const row = db.prepare(`${SELECT} WHERE p.id = ? AND p.account_id = ?`).get(id, accountOf(owner)) as
		| PlayRow
		| undefined;
	if (!row) throw new DomainError('not_found', problem('playMissing'));
	return withDetails(db, owner, [row])[0];
}

function requireGame(
	db: Database,
	owner: Owner,
	id: number
): { id: number; locationId: number | null; mode: Mode | null } {
	const game = db
		.prepare('SELECT id, location_id AS locationId, mode FROM games WHERE id = ? AND account_id = ?')
		.get(id, accountOf(owner)) as { id: number; locationId: number | null; mode: Mode | null } | undefined;
	if (!game) throw new DomainError('not_found', problem('gameMissing'), 'gameId');
	return game;
}

/** Location and its current name; `null` for no location. */
function resolveLocation(
	db: Database,
	owner: Owner,
	id: number | null
): { id: number | null; name: string | null } {
	if (id === null) return { id: null, name: null };
	return { id, name: requireLocation(db, owner, id, 'locationId') };
}

/**
 * The place a request names: one of the account’s locations by its id, or any other place by its name. A
 * name that belongs to a location means that location. `undefined` if it names none.
 */
function chosenPlace(
	db: Database,
	owner: Owner,
	{ locationId, locationName }: Pick<PlayInput, 'locationId' | 'locationName'>
): { id: number | null; name: string | null } | undefined {
	if (locationName === undefined) {
		return locationId === undefined ? undefined : resolveLocation(db, owner, locationId);
	}
	if (locationId != null) {
		throw new DomainError('invalid', problem('locationAndPlace'), 'locationName');
	}
	const known = db
		.prepare('SELECT id, name FROM locations WHERE account_id = ? AND name_key = ?')
		.get(accountOf(owner), textKey(locationName)) as { id: number; name: string } | undefined;
	return known ?? { id: null, name: locationName };
}

/** Places of plays that are not locations of the account, the latest first. */
export function otherPlaces(db: Database, owner: Owner): string[] {
	return db
		.prepare(
			`SELECT location_name FROM plays WHERE account_id = ? AND location_id IS NULL AND location_name IS NOT NULL
			 GROUP BY location_name ORDER BY MAX(played_on) DESC LIMIT 20`
		)
		.pluck()
		.all(accountOf(owner)) as string[];
}

function assertNotFuture(playedOn: string, now: Date): void {
	if (playedOn > todayInBerlin(now)) {
		throw new DomainError('invalid', problem('playInFuture'), 'playedOn');
	}
}

const PLAYER_FIELDS = {
	ids: 'playerIds',
	names: 'newPlayers',
	max: MAX_PLAYERS_PER_PLAY,
	tooMany: TOO_MANY_PLAYERS
};

/**
 * Who was at the table: players by id, from `playerIds`, `newPlayers` and those guests whose name belongs to a
 * player, and the remaining guests, each name once. `kept` are the players the play has so far, for a change that does not
 * name any. Naming somebody in `newPlayers` puts them on the list again.
 */
function resolveTable(
	db: Database,
	owner: Owner,
	data: Pick<PlayInput, 'playerIds' | 'newPlayers' | 'guests'>,
	kept: number[] = []
): { playerIds: number[]; guests: string[] } {
	const named = data.playerIds !== undefined || data.newPlayers !== undefined;
	const ids = new Set(
		named ? resolvePlayers(db, owner, data.playerIds, data.newPlayers, PLAYER_FIELDS) : kept
	);
	for (const name of data.newPlayers ?? []) setRegular(db, owner, playerByName(db, owner, name)!, true);
	const guests = new Map<string, string>();
	for (const name of data.guests ?? []) {
		const player = playerByName(db, owner, name);
		if (player !== undefined) ids.add(player);
		else if (!guests.has(textKey(name))) guests.set(textKey(name), name);
	}
	return { playerIds: [...ids], guests: [...guests.values()] };
}

function assertTableSize(players: number, guests: number): void {
	if (players + guests > MAX_PLAYERS_PER_PLAY) {
		throw new DomainError('invalid', PLAYER_FIELDS.tooMany, 'guests');
	}
}

/** Replaces the guests of the play. */
function setGuests(db: Database, owner: Owner, playId: number, guests: string[]): void {
	db.prepare(
		'DELETE FROM play_guests WHERE play_id IN (SELECT id FROM plays WHERE id = ? AND account_id = ?)'
	).run(playId, accountOf(owner));
	const insert = db.prepare(
		'INSERT INTO play_guests (play_id, name) SELECT id, ? FROM plays WHERE id = ? AND account_id = ?'
	);
	for (const name of guests) insert.run(name, playId, accountOf(owner));
}

/** Replaces the players of the play. */
function setPlayers(db: Database, owner: Owner, playId: number, playerIds: number[]): void {
	db.prepare(
		'DELETE FROM play_players WHERE play_id IN (SELECT id FROM plays WHERE id = ? AND account_id = ?)'
	).run(playId, accountOf(owner));
	const insert = db.prepare(
		`INSERT INTO play_players (play_id, player_id)
		 SELECT p.id, pl.id FROM plays p JOIN players pl ON pl.account_id = p.account_id
		 WHERE p.id = ? AND pl.id = ? AND p.account_id = ?`
	);
	for (const playerId of playerIds) insert.run(playId, playerId, accountOf(owner));
}

/**
 * Sets the expansions used in the play; all of them have to belong to its game. Names of expansions that
 * have been deleted stay unless `clear` is set: nobody can choose them again.
 */
function setExpansions(
	db: Database,
	owner: Owner,
	playId: number,
	gameId: number,
	expansionIds: number[],
	clear = false
): void {
	const find = db.prepare('SELECT name FROM expansions WHERE id = ? AND game_id = ? AND account_id = ?');
	const used = [...new Set(expansionIds)].map((id) => {
		const expansion = find.get(id, gameId, accountOf(owner)) as { name: string } | undefined;
		if (!expansion) {
			throw new DomainError('not_found', problem('playExpansionMissing'), 'expansionIds');
		}
		return { id, name: expansion.name };
	});
	db.prepare(
		`DELETE FROM play_expansions WHERE play_id IN (SELECT id FROM plays WHERE id = ? AND account_id = ?)
		 ${clear ? '' : 'AND expansion_id IS NOT NULL'}`
	).run(playId, accountOf(owner));
	const insert = db.prepare(
		`INSERT INTO play_expansions (play_id, expansion_id, name)
		 SELECT p.id, e.id, ? FROM plays p JOIN expansions e ON e.game_id = ? AND e.account_id = p.account_id
		 WHERE p.id = ? AND e.id = ? AND p.account_id = ?`
	);
	for (const { id, name } of used) insert.run(name, gameId, playId, id, accountOf(owner));
}

/** Reasons explain only why a play didn’t fit. */
function assertReasonsFit(outcome: Outcome | null, reasons: OutcomeReason[] = []): void {
	if (reasons.length > 0 && outcome !== 'didnt_fit') {
		throw new DomainError('invalid', problem('reasonsWithoutAnswer'), 'outcomeReasons');
	}
}

/** The result of a play: either people who won it, or a cooperative game won or lost together. */
type Result = Pick<Play, 'winners' | 'won'>;
const NO_RESULT: Result = { winners: [], won: null };

/**
 * The result after a change. A cooperative game is won or lost together, every other one by the people named.
 * `before` is what was recorded for the same game: it stays, and can still be corrected in its own way, even if
 * the mode of the game has changed since. For a different game it only stays if that one is won in the same way.
 */
function resolveResult(
	mode: Mode | null,
	{ winners, won }: Pick<PlayInput, 'winners' | 'won'>,
	before: Result = NO_RESULT,
	otherGame = false
): Result {
	const together = mode === 'cooperative';
	const named = winners !== undefined && winners.length > 0;
	const answered = won !== undefined && won !== null;
	if (named && (answered || (together && (otherGame || before.winners.length === 0)))) {
		throw new DomainError('invalid', problem('winnersOfCooperative'), 'winners');
	}
	if (answered && !together && (otherGame || before.won === null)) {
		throw new DomainError('invalid', problem('wonNotCooperative'), 'won');
	}
	if (named) return { winners, won: null };
	if (answered) return { winners: [], won };
	const kept = otherGame ? { winners: together ? [] : before.winners, won: together ? before.won : null } : before;
	return { winners: winners ?? kept.winners, won: won === undefined ? kept.won : won };
}

/**
 * Marks who of the people now in the play won it. `named` winners have to be in the play; those from before
 * who have left it are dropped.
 */
function setResult(db: Database, owner: Owner, playId: number, { winners, won }: Result, named: boolean): void {
	const { players, guests } = getPlay(db, owner, playId);
	const present = new Set([...players, ...guests].map(({ name }) => textKey(name)));
	const stranger = named ? winners.find((name) => !present.has(textKey(name))) : undefined;
	if (stranger !== undefined) {
		throw new DomainError('invalid', problem('winnerNotInPlay', stranger), 'winners');
	}
	const keys = new Set(winners.map(textKey));
	const mine = 'play_id IN (SELECT id FROM plays WHERE id = ? AND account_id = ?)';
	const player = db.prepare(`UPDATE play_players SET won = ? WHERE player_id = ? AND ${mine}`);
	for (const { id, name } of players) player.run(keys.has(textKey(name)) ? 1 : 0, id, playId, accountOf(owner));
	const guest = db.prepare(`UPDATE play_guests SET won = ? WHERE id = ? AND ${mine}`);
	for (const { id, name } of guests) guest.run(keys.has(textKey(name)) ? 1 : 0, id, playId, accountOf(owner));
	db.prepare('UPDATE plays SET won = ? WHERE id = ? AND account_id = ?').run(
		won === null ? null : Number(won),
		playId,
		accountOf(owner)
	);
}

/**
 * Logs a play. Without a date it is today (Berlin), without a location it is the game's first one; `null`
 * leaves the location empty, and `locationName` records any other place. The name of the location is recorded and no longer changes when the location is renamed
 * or deleted. The same `requestId` returns the stored play without changing anything. All or nothing: if
 * something fails, no new player is left behind either.
 */
export function createPlay(db: Database, owner: Owner, input: PlayInput, now: Date): Play {
	const data = parseInput(playInputSchema, input, undefined, {
		partial: playInputPartialSchema,
		check: (valid) => {
			if (valid.playedOn !== undefined) assertNotFuture(valid.playedOn, now);
		}
	});
	return db
		.transaction(() => {
			if (data.requestId !== undefined) {
				const stored = db
					.prepare('SELECT id FROM plays WHERE account_id = ? AND request_id = ?')
					.get(accountOf(owner), data.requestId) as { id: number } | undefined;
				if (stored) return getPlay(db, owner, stored.id);
			}
			const game = requireGame(db, owner, data.gameId);
			const playedOn = data.playedOn ?? todayInBerlin(now);
			assertNotFuture(playedOn, now);
			const location = chosenPlace(db, owner, data) ?? resolveLocation(db, owner, game.locationId);
			assertReasonsFit(data.outcome ?? null, data.outcomeReasons);
			const result = resolveResult(game.mode, data);
			const { playerIds, guests } = resolveTable(db, owner, data);
			assertTableSize(playerIds.length, guests.length);

			const id = Number(
				db
					.prepare(
						`INSERT INTO plays (account_id, game_id, played_on, location_id, location_name, note,
						   outcome, outcome_reasons, request_id, created_at)
						 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
					)
					.run(
						accountOf(owner),
						game.id,
						playedOn,
						location.id,
						location.name,
						data.note ?? null,
						data.outcome ?? null,
						JSON.stringify(data.outcomeReasons ?? []),
						data.requestId ?? null,
						now.toISOString()
					).lastInsertRowid
			);
			setPlayers(db, owner, id, playerIds);
			setGuests(db, owner, id, guests);
			setResult(db, owner, id, result, true);
			setExpansions(db, owner, id, game.id, data.expansionIds ?? []);
			return getPlay(db, owner, id);
		})
		.immediate();
}

const MAX_LIMIT = 500;
const LIMIT_MESSAGE = `The limit must be a whole number from 1 to ${MAX_LIMIT}.`;

/** Shape of the search filters for plays; REST and MCP derive their input from it. */
export const playListSchema = strictFilters({
	gameId: z
		.number({ error: 'The game must be an id.' })
		.int('The game must be an id.')
		.optional(),
	from: dateSchema.optional(),
	to: dateSchema.optional(),
	limit: z
		.number({ error: LIMIT_MESSAGE })
		.int(LIMIT_MESSAGE)
		.min(1, LIMIT_MESSAGE)
		.max(MAX_LIMIT, LIMIT_MESSAGE)
		.optional()
});

export interface PlayQuery {
	gameId?: number;
	/** First day, inclusive. */
	from?: string;
	/** Last day, inclusive. */
	to?: string;
	/** At most this many plays: 100 if not given, 500 as the upper limit. */
	limit?: number;
}

/**
 * Checks the filters and builds the conditions that `listPlays` and `countPlays` share. They follow the one for the
 * account, which each query has itself, and are empty without filters.
 */
function playFilter(
	db: Database,
	owner: Owner,
	query: PlayQuery
): { limit: number | undefined; where: string; params: (string | number)[] } {
	const q = parseInput(playListSchema, query);
	if (q.gameId !== undefined) requireGame(db, owner, q.gameId);

	const where: string[] = [];
	const params: (string | number)[] = [];
	if (q.gameId !== undefined) {
		where.push('p.game_id = ?');
		params.push(q.gameId);
	}
	if (q.from !== undefined) {
		where.push('p.played_on >= ?');
		params.push(q.from);
	}
	if (q.to !== undefined) {
		where.push('p.played_on <= ?');
		params.push(q.to);
	}
	return { limit: q.limit, where: where.map((condition) => ` AND ${condition}`).join(''), params };
}

/**
 * The account's plays, newest first: by date, on the same day by the time they were logged (last logged
 * first), finally by id. `countPlays` says how many there would be without the limit.
 */
export function listPlays(db: Database, owner: Owner, query: PlayQuery): Play[] {
	const { limit, where, params } = playFilter(db, owner, query);
	const rows = db
		.prepare(
			`${SELECT} WHERE p.account_id = ?${where} ${NEWEST_FIRST} LIMIT ?`
		)
		.all(accountOf(owner), ...params, limit ?? 100) as PlayRow[];
	return withDetails(db, owner, rows);
}

/** The newest plays of the account in the order of `listPlays`, all of them without `limit`. */
export function newestPlays(db: Database, owner: Owner, limit?: number): Play[] {
	const rows = db
		.prepare(`${SELECT} WHERE p.account_id = ? ${NEWEST_FIRST} LIMIT ?`)
		// In SQLite a negative limit means: none.
		.all(accountOf(owner), limit ?? -1) as PlayRow[];
	return withDetails(db, owner, rows);
}

/** A day with plays: how many, and the game of the newest one. */
export interface PlayDay {
	day: string;
	gameId: number;
	count: number;
}

/** The days from `from` on which something was played, newest first. */
export function playDays(db: Database, owner: Owner, from: string): PlayDay[] {
	const rows = db
		.prepare(`SELECT p.played_on AS day, p.game_id AS gameId FROM plays p WHERE p.account_id = ? AND p.played_on >= ? ${NEWEST_FIRST}`)
		.all(accountOf(owner), from) as Omit<PlayDay, 'count'>[];
	const days: PlayDay[] = [];
	for (const row of rows) {
		const last = days.at(-1);
		if (last?.day === row.day) last.count += 1;
		else days.push({ ...row, count: 1 });
	}
	return days;
}

/** How many plays match the filters of `listPlays`, regardless of the limit. */
export function countPlays(db: Database, owner: Owner, query: PlayQuery): number {
	const { where, params } = playFilter(db, owner, query);
	const row = db
		.prepare(`SELECT COUNT(*) AS n FROM plays p WHERE p.account_id = ?${where}`)
		.get(accountOf(owner), ...params) as { n: number };
	return row.n;
}

/**
 * Changes the given details of a play. If the change names `playerIds` or `newPlayers`, the two together
 * are the complete new list of players; `guests` is the complete new list of guests. Without `guests` they stay, except
 * for those who are players of this play now: they keep their win as a player. Without `locationId`, location and name stay. With
 * `locationId: null` both are emptied, even if the location has already been deleted and only the name was
 * left. A different id records the current name of the new location; the same id leaves the old name as it
 * is. `expansionIds` is the complete new list; a different game without it starts with none.
 * The reasons go away as soon as the outcome is no longer `didnt_fit`; otherwise outcome and reasons stay unless
 * they are given. `winners` is the complete new list of those who won; whoever leaves the play has not won it either.
 * The `requestId` belongs only to logging a play and cannot be changed.
 */
export function updatePlay(
	db: Database,
	owner: Owner,
	id: number,
	patch: PlayPatch,
	now: Date = new Date()
): Play {
	return db
		.transaction(() => {
			const current = db
				.prepare('SELECT location_id AS locationId, game_id AS gameId, outcome FROM plays WHERE id = ? AND account_id = ?')
				.get(id, accountOf(owner)) as Pick<PlayRow, 'locationId' | 'gameId' | 'outcome'> | undefined;
			if (!current) throw new DomainError('not_found', problem('playMissing'));
			const data = parseInput(playInputPatchSchema, patch, undefined, {
				partial: playInputPatchSchema,
				check: (valid) => {
					if (valid.playedOn !== undefined) assertNotFuture(valid.playedOn, now);
				}
			});

			const set: string[] = [];
			const params: (string | number | null)[] = [];
			const gameId = data.gameId ?? current.gameId;
			const otherGame = gameId !== current.gameId;
			const { mode } = requireGame(db, owner, gameId);
			if (data.gameId !== undefined) {
				set.push('game_id = ?');
				params.push(data.gameId);
			}
			if (data.playedOn !== undefined) {
				assertNotFuture(data.playedOn, now);
				set.push('played_on = ?');
				params.push(data.playedOn);
			}
			const location = chosenPlace(db, owner, data);
			if (location && (location.id === null || location.id !== current.locationId)) {
				set.push('location_id = ?', 'location_name = ?');
				params.push(location.id, location.name);
			}
			if (data.note !== undefined) {
				set.push('note = ?');
				params.push(data.note);
			}
			const outcome = data.outcome === undefined ? current.outcome : data.outcome;
			assertReasonsFit(outcome, data.outcomeReasons);
			if (data.outcome !== undefined) {
				set.push('outcome = ?');
				params.push(data.outcome);
			}
			const reasons = outcome === 'didnt_fit' ? data.outcomeReasons : [];
			if (reasons !== undefined) {
				set.push('outcome_reasons = ?');
				params.push(JSON.stringify(reasons));
			}
			dropDoubleGuests(db, owner, { playId: id });
			const before = getPlay(db, owner, id);
			const result = resolveResult(mode, data, before, otherGame);
			const table = resolveTable(db, owner, data, before.players.map((player) => player.id));

			if (set.length > 0) {
				db.prepare(`UPDATE plays SET ${set.join(', ')} WHERE id = ? AND account_id = ?`).run(
					...params,
					id,
					accountOf(owner)
				);
			}
			setPlayers(db, owner, id, table.playerIds);
			if (data.guests) setGuests(db, owner, id, table.guests);
			dropDoubleGuests(db, owner, { playId: id });
			const { players, guests } = getPlay(db, owner, id);
			assertTableSize(players.length, guests.length);
			setResult(db, owner, id, result, data.winners !== undefined);
			if (otherGame || data.expansionIds !== undefined) {
				setExpansions(db, owner, id, gameId, data.expansionIds ?? [], otherGame);
			}
			return getPlay(db, owner, id);
		})
		.immediate();
}

export function deletePlay(db: Database, owner: Owner, id: number): void {
	db.transaction(() => {
		getPlay(db, owner, id);
		db.prepare('DELETE FROM plays WHERE id = ? AND account_id = ?').run(id, accountOf(owner));
	}).immediate();
}
