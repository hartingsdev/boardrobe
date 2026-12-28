import { z } from 'zod';
import { todayInBerlin } from '#lib/shared/dates.js';
import { search } from '#lib/shared/search.js';
import {
	TOO_MANY_EXPLAINERS,
	complexitySchema,
	gameInputPatchSchema,
	gameInputSchema,
	minutesSchema,
	playerCountSchema
} from '#lib/shared/schemas.js';
import {
	ESTIMABLE,
	complexityOf,
	searchKey,
	textKey,
	type Complexity,
	type Estimable,
	type Game,
	type GameInput,
	type NewGameInput
} from '#lib/shared/types.js';
import { compareNames } from '#lib/texts/formats.js';
import { problem } from '#lib/texts/problem.js';
import type { Database } from '#lib/server/db.js';
import { CATEGORIES, TAGS, namesJson, setGameLabels } from '#lib/server/domain/labels.js';
import { checkAll, DomainError, parseInput, strict, strictFilters } from '#lib/server/domain/errors.js';
import { EXPANSIONS_JSON, insertExpansion, sortExpansions } from '#lib/server/domain/expansions.js';
import { requireLocation } from '#lib/server/domain/locations.js';
import { resolvePlayers } from '#lib/server/domain/players.js';
import { checkRanges } from '#lib/server/domain/ranges.js';
import { removeImageFiles, type ImageConfig } from '#lib/server/images.js';
import { accountOf, type Owner } from '#lib/server/scope.js';

const COLUMNS = `id, title, location_id AS locationId, min_players AS minPlayers,
	max_players AS maxPlayers, best_players AS bestPlayers, poor_players AS poorPlayers,
	min_minutes AS minMinutes, max_minutes AS maxMinutes, complexity, edition, year, description,
	min_age AS minAge, weight, bgg_rating AS bggRating, bgg_rated_on AS bggRatedOn, bgg_url AS bggUrl,
	rules_url AS rulesUrl, mode, feel, setup_minutes AS setupMinutes,
	explain_minutes AS explainMinutes,
	${namesJson(CATEGORIES)} AS categories,
	${namesJson(TAGS)} AS tags,
	(SELECT json_group_array(fl.location_id ORDER BY fl.location_id) FROM game_further_locations fl
	  WHERE fl.game_id = games.id) AS locationIds,
	(SELECT json_group_array(player_id) FROM game_explainers WHERE game_id = games.id) AS explainerIds,
	${EXPANSIONS_JSON} AS expansions,
	estimated, note, color, motif, played_before AS playedBefore, image_id AS imageId,
	archived_at AS archivedAt`;

/** Details stored as a JSON array. */
type JsonList = 'bestPlayers' | 'poorPlayers' | 'categories' | 'tags' | 'locationIds' | 'feel' | 'explainerIds' | 'expansions' | 'estimated';
type GameRow = Omit<Game, JsonList | 'playedBefore'> &
	Record<JsonList, string> & { playedBefore: number | null };

function toGame(row: GameRow): Game {
	return {
		...row,
		bestPlayers: JSON.parse(row.bestPlayers) as number[],
		poorPlayers: JSON.parse(row.poorPlayers) as number[],
		categories: JSON.parse(row.categories) as string[],
		tags: JSON.parse(row.tags) as string[],
		// The row holds the further ones; there are none without a first one.
		locationIds: row.locationId === null ? [] : [row.locationId, ...(JSON.parse(row.locationIds) as number[])],
		feel: JSON.parse(row.feel) as Game['feel'],
		explainerIds: (JSON.parse(row.explainerIds) as number[]).sort((a, b) => a - b),
		expansions: sortExpansions(JSON.parse(row.expansions) as Game['expansions']),
		estimated: JSON.parse(row.estimated) as Estimable[],
		playedBefore: row.playedBefore === null ? null : row.playedBefore === 1
	};
}

/** Lists (categories and recommended player counts, for example) have a value as soon as they are not empty. */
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
			problem('complexityFollows', { weight, complexity }),
			'complexity'
		);
	}
	return complexity;
}

/** The day a rating was looked up: today if it is not given, none without a rating; naming one then is an error. */
function ratedOn(rating: number | null, day: string | null | undefined, now: Date): string | null {
	if (rating === null) {
		if (day == null) return null;
		throw new DomainError(
			'invalid',
			problem('ratedOnWithoutRating'),
			'bggRatedOn'
		);
	}
	const today = todayInBerlin(now);
	if (day != null && day > today) {
		throw new DomainError('invalid', problem('ratedOnInFuture'), 'bggRatedOn');
	}
	return day ?? today;
}

/**
 * The locations a request names, checked and the first one first; `undefined` if it names none. `first` is
 * the first one so far and stays it as long as it is in the list, so that adding a second location does not
 * change what plays suggest.
 */
function chosenLocations(
	db: Database,
	owner: Owner,
	{ locationId, locationIds }: Pick<GameInput, 'locationId' | 'locationIds'>,
	first: number | null
): number[] | undefined {
	if (locationId !== undefined) requireLocation(db, owner, locationId, 'locationId');
	if (!locationIds) return locationId === undefined ? undefined : [locationId];
	for (const id of locationIds) requireLocation(db, owner, id, 'locationIds');
	if (locationId !== undefined && !locationIds.includes(locationId)) {
		throw new DomainError('invalid', problem('locationNotInList'), 'locationId');
	}
	const leading = locationId ?? (first !== null && locationIds.includes(first) ? first : locationIds[0]);
	return [leading, ...locationIds.filter((id) => id !== leading)];
}

/** Stores all locations after the first, which is in `games` itself. */
function setFurtherLocations(db: Database, owner: Owner, gameId: number, [, ...further]: number[]): void {
	db.prepare(
		'DELETE FROM game_further_locations WHERE game_id IN (SELECT id FROM games WHERE id = ? AND account_id = ?)'
	).run(gameId, accountOf(owner));
	const insert = db.prepare(
		`INSERT INTO game_further_locations (game_id, location_id)
		 SELECT g.id, l.id FROM games g JOIN locations l ON l.account_id = g.account_id
		 WHERE g.id = ? AND l.id = ? AND g.account_id = ?`
	);
	for (const id of further) insert.run(gameId, id, accountOf(owner));
}

/** Replaces the players who can explain the game: the ids and the names together are the whole list. */
function setExplainers(
	db: Database,
	owner: Owner,
	gameId: number,
	{ explainerIds, newExplainers }: Pick<GameInput, 'explainerIds' | 'newExplainers'>
): void {
	const playerIds = resolvePlayers(db, owner, explainerIds, newExplainers, {
		ids: 'explainerIds',
		names: 'newExplainers',
		max: 50,
		tooMany: TOO_MANY_EXPLAINERS
	});
	db.prepare(
		'DELETE FROM game_explainers WHERE game_id IN (SELECT id FROM games WHERE id = ? AND account_id = ?)'
	).run(gameId, accountOf(owner));
	const insert = db.prepare(
		`INSERT INTO game_explainers (game_id, player_id)
		 SELECT g.id, pl.id FROM games g JOIN players pl ON pl.account_id = g.account_id
		 WHERE g.id = ? AND pl.id = ? AND g.account_id = ?`
	);
	for (const id of playerIds) insert.run(gameId, id, accountOf(owner));
}

type PlayerFields = Pick<Game, 'minPlayers' | 'maxPlayers' | 'bestPlayers' | 'poorPlayers'>;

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
	const limits = (['bestPlayers', 'poorPlayers'] as const).map((field) => () => {
		const tooHigh = maxPlayers === null ? [] : game[field].filter((count) => count > maxPlayers);
		const tooLow = minPlayers === null ? [] : game[field].filter((count) => count < minPlayers);
		const listChanged = changed.has(field);
		if (maxPlayers !== null && tooHigh.length > 0) {
			const values = { counts: tooHigh, list: field, limit: maxPlayers };
			throw listChanged
				? new DomainError('invalid', problem('countsAboveMaximum', values), field)
				: new DomainError('invalid', problem('maximumBelowCounts', values), 'maxPlayers');
		}
		if (minPlayers !== null && tooLow.length > 0) {
			const values = { counts: tooLow, list: field, limit: minPlayers };
			throw listChanged
				? new DomainError('invalid', problem('countsBelowMinimum', values), field)
				: new DomainError('invalid', problem('minimumAboveCounts', values), 'minPlayers');
		}
	});
	checkAll(...limits, () => {
		const both = game.bestPlayers.filter((count) => game.poorPlayers.includes(count));
		if (both.length > 0) {
			throw new DomainError(
				'invalid',
				problem('countsInBothLists', both),
				changed.has('poorPlayers') ? 'poorPlayers' : 'bestPlayers'
			);
		}
	});
}

/** The rules between the numbers of a game, for what is left of an input with mistakes. */
function checkNumbers(game: Partial<Pick<Game, 'minMinutes' | 'maxMinutes'> & PlayerFields>): void {
	const all = {
		minPlayers: game.minPlayers ?? null,
		maxPlayers: game.maxPlayers ?? null,
		bestPlayers: game.bestPlayers ?? [],
		poorPlayers: game.poorPlayers ?? [],
		minMinutes: game.minMinutes ?? null,
		maxMinutes: game.maxMinutes ?? null
	};
	checkAll(
		() => checkRanges(all),
		() => checkPlayerLists(all, new Set(['minPlayers', 'maxPlayers', 'bestPlayers', 'poorPlayers']))
	);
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
export function getGame(db: Database, owner: Owner, id: number): Game {
	const row = db
		.prepare(`SELECT ${COLUMNS} FROM games WHERE id = ? AND account_id = ?`)
		.get(id, accountOf(owner)) as GameRow | undefined;
	if (!row) throw new DomainError('not_found', problem('gameMissing'));
	return toGame(row);
}

/** The columns with the details of a game and their values, the same for creating and changing. */
const details = (game: Omit<Game, 'id' | 'categories' | 'tags' | 'locationIds' | 'expansions' | 'imageId' | 'archivedAt'>) => ({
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
	edition: game.edition,
	year: game.year,
	description: game.description,
	min_age: game.minAge,
	weight: game.weight,
	bgg_rating: game.bggRating,
	bgg_rated_on: game.bggRatedOn,
	bgg_url: game.bggUrl,
	rules_url: game.rulesUrl,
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
	owner: Owner,
	input: NewGameInput,
	now: Date = new Date()
): Game {
	const data = parseInput(gameInputSchema, input, undefined, { partial: gameInputPatchSchema, check: checkNumbers });
	return db
		.transaction(() => {
			const locationIds = chosenLocations(db, owner, data, null);
			if (!locationIds) throw new DomainError('invalid', problem('chooseLocation'), 'locationId');
			const weight = data.weight ?? null;
			const bggRating = data.bggRating ?? null;
			const game = {
				title: data.title,
				locationId: locationIds[0],
				minPlayers: data.minPlayers ?? null,
				maxPlayers: data.maxPlayers ?? null,
				bestPlayers: data.bestPlayers ?? [],
				poorPlayers: data.poorPlayers ?? [],
				minMinutes: data.minMinutes ?? null,
				maxMinutes: data.maxMinutes ?? null,
				complexity: weight === null ? (data.complexity ?? null) : followWeight(weight, data.complexity),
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
				tags: data.tags ?? [],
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
			checkNumbers(game);
			const estimated = markEstimated(data.estimated ?? [], game);
			const row = details({ ...game, estimated });
			const names = Object.keys(row);
			const id = Number(
				db
					.prepare(
						`INSERT INTO games (account_id, ${names.join(', ')})
						 VALUES (@accountId, ${names.map((name) => `@${name}`).join(', ')})`
					)
					.run({ ...row, accountId: accountOf(owner) }).lastInsertRowid
			);
			setGameLabels(CATEGORIES, db, owner, id, game.categories);
			setGameLabels(TAGS, db, owner, id, game.tags);
			setFurtherLocations(db, owner, id, locationIds);
			setExplainers(db, owner, id, data);
			for (const expansion of data.expansions ?? []) {
				insertExpansion(db, owner, id, expansion, 'expansions');
			}
			return getGame(db, owner, id);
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
	category: z.string({ error: 'The category must be text.' }).optional(),
	tag: z.string({ error: 'The tag must be text.' }).optional(),
	archived: z.boolean({ error: 'archived must be true or false.' }).optional()
});

export interface GameQuery {
	/** Part of the title, regardless of upper and lower case; similar titles if none contains it. */
	text?: string;
	locationId?: number;
	/** Games whose range includes this number of players; a game without both limits is left out. */
	players?: number;
	/** Games that take at most this long (longest playing time, otherwise the shortest). */
	maxMinutes?: number;
	complexity?: Complexity;
	/** Whole name of a category, regardless of upper and lower case. */
	category?: string;
	/** The same for a tag. */
	tag?: string;
	/** `false` (default): games on the shelf; `true`: archived ones. */
	archived?: boolean;
}

export interface FoundGames {
	games: Game[];
	/** No title contains the text; the games only have a similar one. */
	onlySimilar: boolean;
}

/**
 * Searches the account's games, sorted by title. If no title contains the text, it finds similar ones, best
 * match first, and says so. That is decided among all games on the shelf (or in the archive), before the other
 * filters: a game they hide is there all the same.
 *
 * With `players` or `maxMinutes`, games for which that
 * detail is unknown are left out. With `players`, both limits have to be known and include the number.
 * The shelf filter (`buildShelves`) comes to the same verdict; it only shows games with an unknown detail
 * under “Missing details” instead of leaving them out. The lists of recommended player counts are not a
 * filter: they only order the shelf.
 */
export function findGames(db: Database, owner: Owner, query: GameQuery): FoundGames {
	const q = parseInput(gameSearchSchema, query);
	if (q.locationId !== undefined) requireLocation(db, owner, q.locationId, 'locationId');

	const shelf = q.archived ? 'archived_at IS NOT NULL' : 'archived_at IS NULL';
	const where: string[] = [shelf];
	const params: (string | number)[] = [];
	if (q.locationId !== undefined) {
		where.push(
			'(location_id = ? OR EXISTS (SELECT 1 FROM game_further_locations fl WHERE fl.game_id = games.id AND fl.location_id = ?))'
		);
		params.push(q.locationId, q.locationId);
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
		db
			.prepare(`SELECT ${COLUMNS} FROM games WHERE account_id = ? AND ${where.join(' AND ')}`)
			.all(accountOf(owner), ...params) as GameRow[]
	).map(toGame);
	for (const [field, wanted] of [['categories', q.category], ['tags', q.tag]] as const) {
		const key = wanted === undefined ? '' : searchKey(wanted);
		if (key === null) games = [];
		if (key) games = games.filter((game) => game[field].some((name) => textKey(name) === key));
	}

	const byTitle = (a: { id: number; title: string }, b: { id: number; title: string }) =>
		compareNames(a.title, b.title) || a.id - b.id;
	games.sort(byTitle);
	if (q.text === undefined) return { games, onlySimilar: false };

	const all = db
		.prepare(`SELECT id, title FROM games WHERE account_id = ? AND ${shelf}`)
		.all(accountOf(owner)) as { id: number; title: string }[];
	const { items, onlySimilar } = search(all.sort(byTitle), q.text, ({ title }) => title);
	const rank = new Map(items.map(({ id }, index) => [id, index]));
	games = games.filter(({ id }) => rank.has(id));
	if (onlySimilar) games.sort((a, b) => rank.get(a.id)! - rank.get(b.id)!);
	return { games, onlySimilar: onlySimilar && games.length > 0 };
}

/** Only the games of `findGames`. Whoever passes a `text` on to somebody needs `findGames`, to say what is only similar. */
export const searchGames = (db: Database, owner: Owner, query: GameQuery): Game[] => findGames(db, owner, query).games;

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
	owner: Owner,
	id: number,
	patch: Partial<GameInput>,
	now: Date = new Date()
): Game {
	return db
		.transaction(() => {
			const current = getGame(db, owner, id);
			const data = parseInput(gameInputPatchSchema, patch, undefined, {
				partial: gameInputPatchSchema,
				// A field that could not be read counts as unknown, not as what was stored before.
				check: (valid, wrong) => {
					const unread = [...wrong].map((field) => [field, field === 'bestPlayers' || field === 'poorPlayers' ? [] : null]);
					checkNumbers({ ...current, ...valid, ...Object.fromEntries(unread) });
				}
			});
			const changes = Object.fromEntries(
				Object.entries(data).filter(([, value]) => value !== undefined)
			) as Partial<GameInput>;

			const locationIds = chosenLocations(db, owner, changes, current.locationId);
			if (locationIds) {
				if (current.archivedAt !== null) {
					throw new DomainError(
						'invalid',
						problem('archivedGameMoved'),
						changes.locationIds ? 'locationIds' : 'locationId'
					);
				}
			}

			const { estimated: listed, newExplainers, locationId: _, locationIds: __, ...fields } = changes;
			const next: Game = { ...current, ...fields, locationId: locationIds?.[0] ?? current.locationId };
			if (next.weight !== null && ('weight' in fields || 'complexity' in fields)) {
				next.complexity = followWeight(next.weight, fields.complexity);
			}
			if ('bggRating' in fields || 'bggRatedOn' in fields) {
				const day = fields.bggRatedOn ?? (next.bggRating === current.bggRating ? current.bggRatedOn : null);
				next.bggRatedOn = ratedOn(next.bggRating, day, now);
			}
			checkAll(
				() => {
					if (['minPlayers', 'maxPlayers', 'minMinutes', 'maxMinutes'].some((key) => key in fields)) checkRanges(next);
				},
				() => {
					if (['minPlayers', 'maxPlayers', 'bestPlayers', 'poorPlayers'].some((key) => key in fields)) {
						checkPlayerLists(next, new Set(Object.keys(fields) as (keyof PlayerFields)[]));
					}
				}
			);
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
			).run({ ...row, id, accountId: accountOf(owner) });
			if (fields.categories) setGameLabels(CATEGORIES, db, owner, id, next.categories);
			if (fields.tags) setGameLabels(TAGS, db, owner, id, next.tags);
			if (locationIds) setFurtherLocations(db, owner, id, locationIds);
			if (fields.explainerIds || newExplainers) {
				setExplainers(db, owner, id, { explainerIds: fields.explainerIds, newExplainers });
			}
			return getGame(db, owner, id);
		})
		.immediate();
}

/**
 * Changes a game depending on what is stored: `change` gets the game and returns the patch for `updateGame`. Reading
 * and writing are one transaction, so nothing that others save in between is lost.
 */
export function changeGame(
	db: Database,
	owner: Owner,
	id: number,
	change: (current: Game) => Partial<GameInput>
): Game {
	return db.transaction(() => updateGame(db, owner, id, change(getGame(db, owner, id)))).immediate();
}

/** Adds one location to those of the game, takes one away, or both. The others stay; the last one cannot go. */
export function changeLocations(
	db: Database,
	owner: Owner,
	id: number,
	{ add, remove }: { add?: number; remove?: number }
): Game {
	return changeGame(db, owner, id, ({ locationIds }) => {
		const left = locationIds.filter((location) => location !== remove);
		return { locationIds: add === undefined ? left : [...left, add] };
	});
}

/** “Looks right”: removes the mark “estimated” from these fields. All other marks stay. */
export function confirmEstimates(db: Database, owner: Owner, id: number, fields: readonly string[]): Game {
	return changeGame(db, owner, id, ({ estimated }) => ({
		estimated: estimated.filter((field) => !fields.includes(field))
	}));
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
	owner: Owner,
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
				.get(accountOf(owner), unique) as { n: number };
			if (owned.n !== (JSON.parse(unique) as number[]).length) {
				throw new DomainError('not_found', problem('someGameMissing'), 'ids');
			}
			return db
				.prepare(
					'UPDATE games SET played_before = ? WHERE account_id = ? AND id IN (SELECT value FROM json_each(?))'
				)
				.run(input.value === null ? null : Number(input.value), accountOf(owner), unique).changes;
		})
		.immediate();
}

/**
 * Archives a game. It keeps its location but is no longer on the shelf there; only deleting the location
 * empties it. A game that is already archived stays unchanged.
 */
export function archiveGame(db: Database, owner: Owner, id: number): Game {
	return db
		.transaction(() => {
			const game = getGame(db, owner, id);
			if (game.archivedAt !== null) return game;
			db.prepare(
				`UPDATE games SET archived_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now')
				 WHERE id = ? AND account_id = ?`
			).run(id, accountOf(owner));
			return getGame(db, owner, id);
		})
		.immediate();
}

/**
 * Restores an archived game, only at the given location, otherwise at its old ones. If it no longer has one
 * (the location was deleted), `locationId` is required. A game on the shelf stays where it is.
 */
export function restoreGame(db: Database, owner: Owner, id: number, locationId?: number): Game {
	return db
		.transaction(() => {
			const game = getGame(db, owner, id);
			if (locationId !== undefined) requireLocation(db, owner, locationId, 'locationId');
			if (game.archivedAt === null) return game;
			const target = locationId ?? game.locationId;
			if (target === null) {
				throw new DomainError('invalid', problem('restoreNeedsLocation'), 'locationId');
			}
			db.prepare('UPDATE games SET archived_at = NULL, location_id = ? WHERE id = ? AND account_id = ?').run(
				target,
				id,
				accountOf(owner)
			);
			if (locationId !== undefined) setFurtherLocations(db, owner, id, [locationId]);
			return getGame(db, owner, id);
		})
		.immediate();
}

/**
 * Deletes a game without plays. With plays, archiving is the only option. Its picture goes with it: the
 * files are deleted only after the database has been changed. Archiving keeps them.
 */
export function deleteGame(db: Database, config: ImageConfig, owner: Owner, id: number): void {
	const imageId = db
		.transaction(() => {
			const game = getGame(db, owner, id);
			const played = db
				.prepare('SELECT 1 FROM plays WHERE account_id = ? AND game_id = ? LIMIT 1')
				.get(accountOf(owner), id);
			if (played) {
				throw new DomainError('conflict', problem('gameHasPlays'));
			}
			db.prepare('DELETE FROM games WHERE id = ? AND account_id = ?').run(id, accountOf(owner));
			return game.imageId;
		})
		.immediate();
	removeImageFiles(config, owner, imageId);
}
