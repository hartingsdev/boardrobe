import { z } from 'zod';
import { todayInBerlin } from '#lib/games/dates.js';
import {
	ESTIMABLE,
	complexityOf,
	complexitySchema,
	gameInputPatchSchema,
	gameInputSchema,
	minutesSchema,
	playerCountSchema,
	textKey,
	type Complexity,
	type Estimable,
	type Game,
	type GameInput
} from '#lib/games/types.js';
import type { Database } from '#lib/server/db.js';
import { DomainError, parseInput, strict, strictFilters } from '#lib/server/domain/errors.js';
import { requireLocation } from '#lib/server/domain/locations.js';
import { requirePlayer } from '#lib/server/domain/players.js';
import { removeImageFiles, type ImageConfig } from '#lib/server/images.js';

const COLUMNS = `id, title, location_id AS locationId, min_players AS minPlayers,
	max_players AS maxPlayers, best_players AS bestPlayers, poor_players AS poorPlayers,
	min_minutes AS minMinutes, max_minutes AS maxMinutes, complexity, tags, edition, year, description,
	min_age AS minAge, weight, bgg_rating AS bggRating, bgg_rated_on AS bggRatedOn, bgg_url AS bggUrl,
	rules_url AS rulesUrl, categories, mode, feel, setup_minutes AS setupMinutes,
	explain_minutes AS explainMinutes,
	(SELECT json_group_array(player_id) FROM game_explainers WHERE game_id = games.id) AS explainerIds,
	estimated, note, color, motif, played_before AS playedBefore, image_id AS imageId,
	archived_at AS archivedAt`;

/** Details stored as a JSON array. */
type JsonList = 'bestPlayers' | 'poorPlayers' | 'tags' | 'categories' | 'feel' | 'explainerIds' | 'estimated';
type GameRow = Omit<Game, JsonList | 'playedBefore'> &
	Record<JsonList, string> & { playedBefore: number | null };

function toGame(row: GameRow): Game {
	return {
		...row,
		bestPlayers: JSON.parse(row.bestPlayers) as number[],
		poorPlayers: JSON.parse(row.poorPlayers) as number[],
		tags: JSON.parse(row.tags) as string[],
		categories: JSON.parse(row.categories) as Game['categories'],
		feel: JSON.parse(row.feel) as Game['feel'],
		explainerIds: (JSON.parse(row.explainerIds) as number[]).sort((a, b) => a - b),
		estimated: JSON.parse(row.estimated) as Estimable[],
		playedBefore: row.playedBefore === null ? null : row.playedBefore === 1
	};
}

/** Leaves out repetitions regardless of upper and lower case; the first spelling counts. */
function uniqueTags(tags: string[]): string[] {
	const seen = new Set<string>();
	return tags.filter((tag) => {
		const key = textKey(tag);
		if (seen.has(key)) return false;
		seen.add(key);
		return true;
	});
}

/** Lists (tags and recommended player counts, for example) have a value as soon as they are not empty. */
const hasValue = (game: Pick<Game, Estimable>, field: Estimable): boolean => {
	const value = game[field];
	return Array.isArray(value) ? value.length > 0 : value !== null;
};

/**
 * Marks in a fixed order, without repetition and only for fields that have a value. A complexity that
 * follows from `weight` has no mark of its own: what may be estimated is the number.
 */
function markEstimated(listed: readonly Estimable[], game: Pick<Game, Estimable>): Estimable[] {
	return ESTIMABLE.filter(
		(field) =>
			listed.includes(field) && hasValue(game, field) && !(field === 'complexity' && game.weight !== null)
	);
}

/**
 * The complexity for this number. If the request names a different one, that is an error instead of being
 * ignored silently.
 */
function followWeight(weight: number, named: Complexity | null | undefined): Complexity {
	const complexity = complexityOf(weight);
	if (named != null && named !== complexity) {
		throw new DomainError(
			'invalid',
			`The complexity follows from the number: ${weight} is ${complexity}. Change or remove the number instead.`,
			'complexity'
		);
	}
	return complexity;
}

/** The day a rating was looked up: today if it is not given, none without a rating. */
function ratedOn(rating: number | null, day: string | null | undefined, now: Date): string | null {
	if (rating === null) return null;
	const today = todayInBerlin(now);
	if (day != null && day > today) {
		throw new DomainError(
			'invalid',
			'The day the rating was looked up can’t be in the future.',
			'bggRatedOn'
		);
	}
	return day ?? today;
}

/** Replaces the players who can explain the game; all of them have to belong to the account. */
function setExplainers(db: Database, accountId: number, gameId: number, playerIds: number[]): void {
	for (const id of playerIds) requirePlayer(db, accountId, id, 'explainerIds');
	db.prepare(
		'DELETE FROM game_explainers WHERE game_id IN (SELECT id FROM games WHERE id = ? AND account_id = ?)'
	).run(gameId, accountId);
	const insert = db.prepare('INSERT INTO game_explainers (game_id, player_id) VALUES (?, ?)');
	for (const id of playerIds) insert.run(gameId, id);
}

/** The upper limit of a range must not be below the lower one. */
function checkRanges(game: Pick<Game, 'minPlayers' | 'maxPlayers' | 'minMinutes' | 'maxMinutes'>): void {
	const { minPlayers, maxPlayers, minMinutes, maxMinutes } = game;
	if (minPlayers !== null && maxPlayers !== null && maxPlayers < minPlayers) {
		throw new DomainError(
			'invalid',
			`The maximum number of players (${maxPlayers}) can’t be below the minimum (${minPlayers}).`,
			'maxPlayers'
		);
	}
	if (minMinutes !== null && maxMinutes !== null && maxMinutes < minMinutes) {
		throw new DomainError(
			'invalid',
			`The longest playing time (${maxMinutes} min) can’t be below the shortest (${minMinutes} min).`,
			'maxMinutes'
		);
	}
}

type PlayerFields = Pick<Game, 'minPlayers' | 'maxPlayers' | 'bestPlayers' | 'poorPlayers'>;
type ListField = 'bestPlayers' | 'poorPlayers';

const LIST_NAMES: Record<ListField, string> = {
	bestPlayers: 'Best with',
	poorPlayers: 'Not great with'
};

const and = new Intl.ListFormat('en-GB', { type: 'conjunction' });
/** “5” or “5 and 6”. */
const these = (list: number[]) => and.format(list.map(String));
const verb = (list: number[], one: string, many: string) => (list.length === 1 ? one : many);

/**
 * No player count is in both lists, and where the allowed number of players is known, all counts lie
 * within it (even if only one limit is known). `changed` names the fields the request changes; the error
 * names the field the person is changing right now: for a count outside the limits the list if it is being
 * changed, otherwise the limit, and for a count in both lists the changed list. When creating, everything
 * counts as changed. If there are several violations, the first one is reported: first the limits (per
 * list), then the overlap.
 */
function checkPlayerLists(game: PlayerFields, changed: ReadonlySet<keyof PlayerFields>): void {
	const { minPlayers, maxPlayers } = game;
	for (const field of ['bestPlayers', 'poorPlayers'] as const) {
		const tooHigh = maxPlayers === null ? [] : game[field].filter((count) => count > maxPlayers);
		const tooLow = minPlayers === null ? [] : game[field].filter((count) => count < minPlayers);
		const name = `“${LIST_NAMES[field]}”`;
		const listChanged = changed.has(field);
		if (tooHigh.length > 0) {
			throw new DomainError(
				'invalid',
				listChanged
					? `${these(tooHigh)} ${verb(tooHigh, 'doesn’t', 'don’t')} fit ${name}: the game allows at most ${maxPlayers} ${maxPlayers === 1 ? 'player' : 'players'}.`
					: `The maximum number of players (${maxPlayers}) doesn’t fit ${name}, which includes ${these(tooHigh)}. Remove ${verb(tooHigh, 'it', 'them')} from that list or raise the number of players.`,
				listChanged ? field : 'maxPlayers'
			);
		}
		if (tooLow.length > 0) {
			throw new DomainError(
				'invalid',
				listChanged
					? `${these(tooLow)} ${verb(tooLow, 'doesn’t', 'don’t')} fit ${name}: the game needs at least ${minPlayers} players.`
					: `The minimum number of players (${minPlayers}) doesn’t fit ${name}, which includes ${these(tooLow)}. Remove ${verb(tooLow, 'it', 'them')} from that list or lower the number of players.`,
				listChanged ? field : 'minPlayers'
			);
		}
	}
	const both = game.bestPlayers.filter((count) => game.poorPlayers.includes(count));
	if (both.length > 0) {
		const [best, poor] = [LIST_NAMES.bestPlayers, LIST_NAMES.poorPlayers];
		throw new DomainError(
			'invalid',
			`${these(both)} ${verb(both, 'is', 'are')} in both “${best}” and “${poor}”. A player count belongs in only one of the lists.`,
			changed.has('poorPlayers') ? 'poorPlayers' : 'bestPlayers'
		);
	}
}

/**
 * A game as REST, MCP and the export show it: its own picture appears only as yes or no, without its
 * identifier (which belongs to the web interface, where the picture is opened as a page in one's own
 * account).
 */
export type PublicGame = Omit<Game, 'imageId'> & { hasImage: boolean };
export function publicGame({ imageId, ...game }: Game): PublicGame {
	return { ...game, hasImage: imageId !== null };
}

/** The game with this id in the account, even if archived. */
export function getGame(db: Database, accountId: number, id: number): Game {
	const row = db
		.prepare(`SELECT ${COLUMNS} FROM games WHERE id = ? AND account_id = ?`)
		.get(id, accountId) as GameRow | undefined;
	if (!row) throw new DomainError('not_found', 'This game doesn’t exist.');
	return toGame(row);
}

/** The columns with the details of a game and their values, the same for creating and changing. */
const details = (game: Omit<Game, 'id' | 'imageId' | 'archivedAt'>) => ({
	title: game.title,
	title_key: textKey(game.title),
	location_id: game.locationId,
	min_players: game.minPlayers,
	max_players: game.maxPlayers,
	best_players: JSON.stringify(game.bestPlayers),
	poor_players: JSON.stringify(game.poorPlayers),
	min_minutes: game.minMinutes,
	max_minutes: game.maxMinutes,
	complexity: game.complexity,
	tags: JSON.stringify(game.tags),
	edition: game.edition,
	year: game.year,
	description: game.description,
	min_age: game.minAge,
	weight: game.weight,
	bgg_rating: game.bggRating,
	bgg_rated_on: game.bggRatedOn,
	bgg_url: game.bggUrl,
	rules_url: game.rulesUrl,
	categories: JSON.stringify(game.categories),
	mode: game.mode,
	feel: JSON.stringify(game.feel),
	setup_minutes: game.setupMinutes,
	explain_minutes: game.explainMinutes,
	estimated: JSON.stringify(game.estimated),
	note: game.note,
	color: game.color,
	motif: game.motif,
	played_before: game.playedBefore === null ? null : Number(game.playedBefore)
});

/** Creates a game. The location has to belong to the account; only the import checks for duplicates. */
export function createGame(
	db: Database,
	accountId: number,
	input: GameInput,
	now: Date = new Date()
): Game {
	const data = parseInput(gameInputSchema, input);
	return db
		.transaction(() => {
			requireLocation(db, accountId, data.locationId, 'locationId');
			const weight = data.weight ?? null;
			const bggRating = data.bggRating ?? null;
			const game = {
				title: data.title,
				locationId: data.locationId,
				minPlayers: data.minPlayers ?? null,
				maxPlayers: data.maxPlayers ?? null,
				bestPlayers: data.bestPlayers ?? [],
				poorPlayers: data.poorPlayers ?? [],
				minMinutes: data.minMinutes ?? null,
				maxMinutes: data.maxMinutes ?? null,
				complexity: weight === null ? (data.complexity ?? null) : followWeight(weight, data.complexity),
				tags: uniqueTags(data.tags ?? []),
				edition: data.edition ?? null,
				year: data.year ?? null,
				description: data.description ?? null,
				minAge: data.minAge ?? null,
				weight,
				bggRating,
				bggRatedOn: ratedOn(bggRating, data.bggRatedOn, now),
				bggUrl: data.bggUrl ?? null,
				rulesUrl: data.rulesUrl ?? null,
				categories: data.categories ?? [],
				mode: data.mode ?? null,
				feel: data.feel ?? [],
				setupMinutes: data.setupMinutes ?? null,
				explainMinutes: data.explainMinutes ?? null,
				explainerIds: data.explainerIds ?? [],
				note: data.note ?? null,
				color: data.color ?? null,
				motif: data.motif ?? null,
				playedBefore: data.playedBefore ?? null
			};
			checkRanges(game);
			checkPlayerLists(game, new Set(['minPlayers', 'maxPlayers', 'bestPlayers', 'poorPlayers']));
			const estimated = markEstimated(data.estimated ?? [], game);
			const row = { account_id: accountId, ...details({ ...game, estimated }) };
			const names = Object.keys(row);
			const id = Number(
				db
					.prepare(
						`INSERT INTO games (${names.join(', ')}) VALUES (${names.map((name) => `@${name}`).join(', ')})`
					)
					.run(row).lastInsertRowid
			);
			setExplainers(db, accountId, id, game.explainerIds);
			return getGame(db, accountId, id);
		})
		.immediate();
}

/** Shape of the search filters; REST and MCP derive their input from it. */
export const gameSearchSchema = strictFilters({
	text: z.string({ error: 'The search text must be text.' }).optional(),
	locationId: z.number({ error: 'The location must be an id.' }).optional(),
	players: playerCountSchema.optional(),
	maxMinutes: minutesSchema.optional(),
	complexity: complexitySchema.optional(),
	tag: z.string({ error: 'The tag must be text.' }).optional(),
	archived: z.boolean({ error: 'archived must be true or false.' }).optional()
});

export interface GameQuery {
	/** Part of the title, regardless of upper and lower case. */
	text?: string;
	locationId?: number;
	/** Games whose range includes this number of players; a game without both limits is left out. */
	players?: number;
	/** Games that take at most this long (longest playing time, otherwise the shortest). */
	maxMinutes?: number;
	complexity?: Complexity;
	/** Whole tag. */
	tag?: string;
	/** `false` (default): games on the shelf; `true`: archived ones. */
	archived?: boolean;
}

/**
 * Searches the account's games, sorted by title. With `players` or `maxMinutes`, games for which that
 * detail is unknown are left out. With `players`, both limits have to be known and include the number.
 * The shelf filter (`buildShelves`) comes to the same verdict; it only shows games with an unknown detail
 * under “Missing details” instead of leaving them out. The lists of recommended player counts are not a
 * filter: they only order the shelf.
 */
export function searchGames(db: Database, accountId: number, query: GameQuery): Game[] {
	const q = parseInput(gameSearchSchema, query);
	if (q.locationId !== undefined) requireLocation(db, accountId, q.locationId, 'locationId');

	const where = ['account_id = ?', q.archived ? 'archived_at IS NOT NULL' : 'archived_at IS NULL'];
	const params: (string | number)[] = [accountId];
	const text = q.text === undefined ? '' : textKey(q.text);
	// instr instead of LIKE: special characters such as % and _ are taken literally.
	if (text) {
		where.push('instr(title_key, ?) > 0');
		params.push(text);
	}
	if (q.locationId !== undefined) {
		where.push('location_id = ?');
		params.push(q.locationId);
	}
	if (q.players !== undefined) {
		// Both limits have to be known; NULL drops out of the comparison and so out of the selection.
		where.push('min_players <= ?', 'max_players >= ?');
		params.push(q.players, q.players);
	}
	if (q.maxMinutes !== undefined) {
		where.push('COALESCE(max_minutes, min_minutes) <= ?');
		params.push(q.maxMinutes);
	}
	if (q.complexity !== undefined) {
		where.push('complexity = ?');
		params.push(q.complexity);
	}

	let games = (
		db.prepare(`SELECT ${COLUMNS} FROM games WHERE ${where.join(' AND ')}`).all(...params) as GameRow[]
	).map(toGame);
	const tag = q.tag === undefined ? '' : textKey(q.tag);
	if (tag) games = games.filter((game) => game.tags.some((t) => textKey(t) === tag));

	const collator = new Intl.Collator('en');
	return games.sort((a, b) => collator.compare(a.title, b.title) || a.id - b.id);
}

/**
 * Changes the given fields. If the patch changes fields that can be estimated, `estimated` decides only
 * about those: they keep or get the mark “estimated” if the patch lists them there, otherwise they lose
 * it; marks on all other fields stay, and a field that is listed there but not changed is not marked. If
 * the patch changes no field that can be estimated, `estimated` replaces the whole list (this is how
 * “Looks right” removes marks). Marks on fields without a value are dropped. Archived games cannot be
 * moved to another location; `restoreGame` is there for that.
 *
 * With a known `weight`, `complexity` follows from it; when the number is emptied, the complexity stays. A
 * new `bggRating` without `bggRatedOn` counts as looked up today, an unchanged one keeps its day.
 */
export function updateGame(
	db: Database,
	accountId: number,
	id: number,
	patch: Partial<GameInput>,
	now: Date = new Date()
): Game {
	return db
		.transaction(() => {
			const current = getGame(db, accountId, id);
			const data = parseInput(gameInputPatchSchema, patch);
			const changes = Object.fromEntries(
				Object.entries(data).filter(([, value]) => value !== undefined)
			) as Partial<GameInput>;

			if (changes.locationId !== undefined) {
				requireLocation(db, accountId, changes.locationId, 'locationId');
				if (current.archivedAt !== null) {
					throw new DomainError(
						'invalid',
						'An archived game can’t be moved. Restore it first.',
						'locationId'
					);
				}
			}

			const { estimated: listed, ...fields } = changes;
			const next: Game = { ...current, ...fields };
			if (fields.tags) next.tags = uniqueTags(fields.tags);
			if (next.weight !== null && ('weight' in fields || 'complexity' in fields)) {
				next.complexity = followWeight(next.weight, fields.complexity);
			}
			if ('bggRating' in fields || 'bggRatedOn' in fields) {
				const day = fields.bggRatedOn ?? (next.bggRating === current.bggRating ? current.bggRatedOn : null);
				next.bggRatedOn = ratedOn(next.bggRating, day, now);
			}
			if (['minPlayers', 'maxPlayers', 'minMinutes', 'maxMinutes'].some((key) => key in fields)) {
				checkRanges(next);
			}
			if (['minPlayers', 'maxPlayers', 'bestPlayers', 'poorPlayers'].some((key) => key in fields)) {
				checkPlayerLists(next, new Set(Object.keys(fields) as (keyof PlayerFields)[]));
			}
			const patched = ESTIMABLE.filter((field) => field in fields);
			next.estimated = markEstimated(
				patched.length === 0
					? (listed ?? current.estimated)
					: [
							...current.estimated.filter((field) => !patched.includes(field)),
							...patched.filter((field) => listed?.includes(field))
						],
				next
			);

			const row = details(next);
			db.prepare(
				`UPDATE games SET ${Object.keys(row)
					.map((name) => `${name} = @${name}`)
					.join(', ')} WHERE id = @id AND account_id = @accountId`
			).run({ ...row, id, accountId });
			if (fields.explainerIds) setExplainers(db, accountId, id, next.explainerIds);
			return getGame(db, accountId, id);
		})
		.immediate();
}

const IDS_MESSAGE = 'The games must be given as a list of ids.';

/** Shape of `setPlayedBefore`; REST and MCP derive their input from it. */
export const playedBeforeSchema = strict({
	ids: z
		.array(z.number({ error: IDS_MESSAGE }).int(IDS_MESSAGE), { error: IDS_MESSAGE })
		.max(200, 'You can change at most 200 games at once.'),
	value: z.boolean({ error: '“Played before” must be yes, no or unknown.' }).nullable()
});

/** Sets “played before the app” for up to 200 games. All or nothing; returns how many. */
export function setPlayedBefore(
	db: Database,
	accountId: number,
	ids: number[],
	value: boolean | null
): number {
	const input = parseInput(playedBeforeSchema, { ids, value });
	const unique = JSON.stringify([...new Set(input.ids)]);
	return db
		.transaction(() => {
			const owned = db
				.prepare(
					'SELECT COUNT(*) AS n FROM games WHERE account_id = ? AND id IN (SELECT value FROM json_each(?))'
				)
				.get(accountId, unique) as { n: number };
			if (owned.n !== (JSON.parse(unique) as number[]).length) {
				throw new DomainError('not_found', 'At least one of the games doesn’t exist.', 'ids');
			}
			return db
				.prepare(
					'UPDATE games SET played_before = ? WHERE account_id = ? AND id IN (SELECT value FROM json_each(?))'
				)
				.run(input.value === null ? null : Number(input.value), accountId, unique).changes;
		})
		.immediate();
}

/**
 * Archives a game. It keeps its location but is no longer on the shelf there; only deleting the location
 * empties it. A game that is already archived stays unchanged.
 */
export function archiveGame(db: Database, accountId: number, id: number): Game {
	return db
		.transaction(() => {
			const game = getGame(db, accountId, id);
			if (game.archivedAt !== null) return game;
			db.prepare(
				`UPDATE games SET archived_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
				 WHERE id = ? AND account_id = ?`
			).run(id, accountId);
			return getGame(db, accountId, id);
		})
		.immediate();
}

/**
 * Restores an archived game, at the given location, otherwise at its old one. If it no longer has one
 * (the location was deleted), `locationId` is required. A game on the shelf stays where it is.
 */
export function restoreGame(db: Database, accountId: number, id: number, locationId?: number): Game {
	return db
		.transaction(() => {
			const game = getGame(db, accountId, id);
			if (locationId !== undefined) requireLocation(db, accountId, locationId, 'locationId');
			if (game.archivedAt === null) return game;
			const target = locationId ?? game.locationId;
			if (target === null) {
				throw new DomainError(
					'invalid',
					'Choose a location for the game to go back to.',
					'locationId'
				);
			}
			db.prepare('UPDATE games SET archived_at = NULL, location_id = ? WHERE id = ? AND account_id = ?').run(
				target,
				id,
				accountId
			);
			return getGame(db, accountId, id);
		})
		.immediate();
}

/**
 * Deletes a game without plays. With plays, archiving is the only option. Its picture goes with it: the
 * files are deleted only after the database has been changed. Archiving keeps them.
 */
export function deleteGame(db: Database, config: ImageConfig, accountId: number, id: number): void {
	const imageId = db
		.transaction(() => {
			const game = getGame(db, accountId, id);
			const played = db
				.prepare('SELECT 1 FROM plays WHERE account_id = ? AND game_id = ? LIMIT 1')
				.get(accountId, id);
			if (played) {
				throw new DomainError('conflict', 'This game has plays. Archive it instead.');
			}
			db.prepare('DELETE FROM games WHERE id = ? AND account_id = ?').run(id, accountId);
			return game.imageId;
		})
		.immediate();
	removeImageFiles(config, accountId, imageId);
}
