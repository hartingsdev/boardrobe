import { z } from 'zod';
import {
	ESTIMABLE,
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
import { DomainError, parseInput, strict } from '#lib/server/domain/errors.js';
import { requireLocation } from '#lib/server/domain/locations.js';

const COLUMNS = `id, title, location_id AS locationId, min_players AS minPlayers,
	max_players AS maxPlayers, min_minutes AS minMinutes, max_minutes AS maxMinutes, complexity,
	tags, estimated, note, color, played_before AS playedBefore, bgg_id AS bggId,
	image_id AS imageId, archived_at AS archivedAt`;

type GameRow = Omit<Game, 'tags' | 'estimated' | 'playedBefore'> & {
	tags: string;
	estimated: string;
	playedBefore: number | null;
};

function toGame(row: GameRow): Game {
	return {
		...row,
		tags: JSON.parse(row.tags) as string[],
		estimated: JSON.parse(row.estimated) as Estimable[],
		playedBefore: row.playedBefore === null ? null : row.playedBefore === 1
	};
}

/** Wiederholungen weglassen, ohne auf Groß- und Kleinschreibung zu achten; die erste Schreibweise gilt. */
function uniqueTags(tags: string[]): string[] {
	const seen = new Set<string>();
	return tags.filter((tag) => {
		const key = textKey(tag);
		if (seen.has(key)) return false;
		seen.add(key);
		return true;
	});
}

const hasValue = (game: Pick<Game, Estimable>, field: Estimable): boolean =>
	field === 'tags' ? game.tags.length > 0 : game[field] !== null;

/** Markierungen in fester Reihenfolge, ohne Wiederholung und nur für Felder, die einen Wert haben. */
function markEstimated(listed: readonly Estimable[], game: Pick<Game, Estimable>): Estimable[] {
	return ESTIMABLE.filter((field) => listed.includes(field) && hasValue(game, field));
}

/** Die obere Grenze eines Bereichs darf nicht unter der unteren liegen. */
function checkRanges(game: Pick<Game, 'minPlayers' | 'maxPlayers' | 'minMinutes' | 'maxMinutes'>): void {
	const { minPlayers, maxPlayers, minMinutes, maxMinutes } = game;
	if (minPlayers !== null && maxPlayers !== null && maxPlayers < minPlayers) {
		throw new DomainError(
			'invalid',
			`Die höchste Spielerzahl (${maxPlayers}) darf nicht unter der niedrigsten (${minPlayers}) liegen.`,
			'maxPlayers'
		);
	}
	if (minMinutes !== null && maxMinutes !== null && maxMinutes < minMinutes) {
		throw new DomainError(
			'invalid',
			`Die längste Dauer (${maxMinutes} min) darf nicht unter der kürzesten (${minMinutes} min) liegen.`,
			'maxMinutes'
		);
	}
}

/** Das Spiel mit dieser Nummer im Konto, auch archiviert. */
export function getGame(db: Database, accountId: number, id: number): Game {
	const row = db
		.prepare(`SELECT ${COLUMNS} FROM games WHERE id = ? AND account_id = ?`)
		.get(id, accountId) as GameRow | undefined;
	if (!row) throw new DomainError('not_found', 'Dieses Spiel gibt es nicht.');
	return toGame(row);
}

/** Legt ein Spiel an. Der Standort muss zum Konto gehören; Dubletten prüft nur der Import. */
export function createGame(db: Database, accountId: number, input: GameInput): Game {
	const data = parseInput(gameInputSchema, input);
	return db
		.transaction(() => {
			requireLocation(db, accountId, data.locationId, 'locationId');
			const game = {
				minPlayers: data.minPlayers ?? null,
				maxPlayers: data.maxPlayers ?? null,
				minMinutes: data.minMinutes ?? null,
				maxMinutes: data.maxMinutes ?? null,
				complexity: data.complexity ?? null,
				tags: uniqueTags(data.tags ?? [])
			};
			checkRanges(game);
			const estimated = markEstimated(data.estimated ?? [], game);
			const { lastInsertRowid } = db
				.prepare(
					`INSERT INTO games (account_id, title, title_key, location_id, min_players, max_players,
					   min_minutes, max_minutes, complexity, tags, estimated, note, color, played_before, bgg_id)
					 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
				)
				.run(
					accountId,
					data.title,
					textKey(data.title),
					data.locationId,
					game.minPlayers,
					game.maxPlayers,
					game.minMinutes,
					game.maxMinutes,
					game.complexity,
					JSON.stringify(game.tags),
					JSON.stringify(estimated),
					data.note ?? null,
					data.color ?? null,
					data.playedBefore === undefined || data.playedBefore === null
						? null
						: Number(data.playedBefore),
					data.bggId ?? null
				);
			return getGame(db, accountId, Number(lastInsertRowid));
		})
		.immediate();
}

/** Form der Suchfilter; REST und MCP leiten ihre Eingaben daraus ab. */
export const gameSearchSchema = z.strictObject(
	{
		text: z.string({ error: 'Der Suchtext muss Text sein.' }).optional(),
		locationId: z.number({ error: 'Der Standort muss eine Nummer sein.' }).optional(),
		players: playerCountSchema.optional(),
		maxMinutes: minutesSchema.optional(),
		complexity: complexitySchema.optional(),
		tag: z.string({ error: 'Das Schlagwort muss Text sein.' }).optional(),
		archived: z.boolean({ error: 'archived muss wahr oder falsch sein.' }).optional()
	},
	{
		error: (issue) =>
			issue.code === 'unrecognized_keys'
				? `Unbekannter Filter: ${issue.keys.join(', ')}.`
				: 'Die Suche muss als Objekt angegeben werden.'
	}
);

export interface GameQuery {
	/** Teil des Titels, ohne Beachtung von Groß- und Kleinschreibung. */
	text?: string;
	locationId?: number;
	/** Spiele, deren Bereich diese Personenzahl enthält; ohne beide Grenzen fällt ein Spiel weg. */
	players?: number;
	/** Spiele, die höchstens so lange dauern (längste Dauer, sonst kürzeste). */
	maxMinutes?: number;
	complexity?: Complexity;
	/** Ganzes Schlagwort. */
	tag?: string;
	/** `false` (Standard): Spiele im Regal; `true`: archivierte. */
	archived?: boolean;
}

/**
 * Sucht Spiele des Kontos, deutsch nach Titel sortiert. Wer `players` oder `maxMinutes` angibt,
 * bekommt keine Spiele, deren Angabe dazu unbekannt ist. Bei `players` müssen beide Grenzen bekannt
 * sein und die Zahl einschließen. Das gleiche Urteil fällt der Regalfilter (`buildShelves`), mit
 * zwei Unterschieden: Er zeigt Spiele mit unbekannter Angabe unter „Angaben fehlen“, statt sie
 * wegzulassen, und er rechnet mit den wirksamen Werten, also auch mit denen von BGG. Diese Suche
 * kennt nur die gespeicherten Angaben des Spiels.
 */
export function searchGames(db: Database, accountId: number, query: GameQuery): Game[] {
	const q = parseInput(gameSearchSchema, query);
	if (q.locationId !== undefined) requireLocation(db, accountId, q.locationId, 'locationId');

	const where = ['account_id = ?', q.archived ? 'archived_at IS NOT NULL' : 'archived_at IS NULL'];
	const params: (string | number)[] = [accountId];
	const text = q.text === undefined ? '' : textKey(q.text);
	// instr statt LIKE: Sonderzeichen wie % und _ gelten wörtlich.
	if (text) {
		where.push('instr(title_key, ?) > 0');
		params.push(text);
	}
	if (q.locationId !== undefined) {
		where.push('location_id = ?');
		params.push(q.locationId);
	}
	if (q.players !== undefined) {
		// Beide Grenzen müssen bekannt sein; NULL fällt aus dem Vergleich und damit aus der Auswahl.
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

	const collator = new Intl.Collator('de');
	return games.sort((a, b) => collator.compare(a.title, b.title) || a.id - b.id);
}

/**
 * Ändert die genannten Felder. Ändert der Patch schätzbare Felder, bestimmt `estimated` nur über
 * diese: sie behalten oder bekommen die Markierung „geschätzt“, wenn der Patch sie dort aufführt,
 * sonst verlieren sie sie; Markierungen an allen anderen Feldern bleiben, und ein dort genanntes,
 * nicht geändertes Feld wird nicht markiert. Ändert der Patch kein schätzbares Feld, ersetzt
 * `estimated` die ganze Liste („Stimmt so“ entfernt so Markierungen). Markierungen an Feldern ohne
 * Wert entfallen. Archivierte Spiele lassen sich nicht umziehen, dafür gibt es `restoreGame`.
 */
export function updateGame(db: Database, accountId: number, id: number, patch: Partial<GameInput>): Game {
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
						'Ein archiviertes Spiel lässt sich nicht umziehen. Stelle es zuerst wieder her.',
						'locationId'
					);
				}
			}

			const { estimated: listed, ...fields } = changes;
			const next: Game = { ...current, ...fields };
			if (fields.tags) next.tags = uniqueTags(fields.tags);
			if (['minPlayers', 'maxPlayers', 'minMinutes', 'maxMinutes'].some((key) => key in fields)) {
				checkRanges(next);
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

			db.prepare(
				`UPDATE games SET title = ?, title_key = ?, location_id = ?, min_players = ?, max_players = ?,
				   min_minutes = ?, max_minutes = ?, complexity = ?, tags = ?, estimated = ?, note = ?, color = ?,
				   played_before = ?, bgg_id = ?
				 WHERE id = ? AND account_id = ?`
			).run(
				next.title,
				textKey(next.title),
				next.locationId,
				next.minPlayers,
				next.maxPlayers,
				next.minMinutes,
				next.maxMinutes,
				next.complexity,
				JSON.stringify(next.tags),
				JSON.stringify(next.estimated),
				next.note,
				next.color,
				next.playedBefore === null ? null : Number(next.playedBefore),
				next.bggId,
				id,
				accountId
			);
			return getGame(db, accountId, id);
		})
		.immediate();
}

const IDS_MESSAGE = 'Die Spiele müssen als Liste von Nummern angegeben werden.';

/** Form von `setPlayedBefore`; REST und MCP leiten ihre Eingaben daraus ab. */
export const playedBeforeSchema = strict({
	ids: z
		.array(z.number({ error: IDS_MESSAGE }).int(IDS_MESSAGE), { error: IDS_MESSAGE })
		.max(200, 'Du kannst höchstens 200 Spiele auf einmal ändern.'),
	value: z.boolean({ error: '„Schon gespielt“ muss ja, nein oder unbekannt sein.' }).nullable()
});

/** Setzt „schon vor der App gespielt“ für bis zu 200 Spiele. Alles oder nichts; liefert die Anzahl. */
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
				throw new DomainError('not_found', 'Mindestens eines der Spiele gibt es nicht.', 'ids');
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
 * Archiviert ein Spiel. Es behält seinen Standort, steht dort aber nicht mehr im Regal; erst das
 * Löschen des Standorts leert ihn. Ein archiviertes Spiel bleibt unverändert.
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
 * Stellt ein archiviertes Spiel wieder her, am angegebenen Standort, sonst an seinem alten. Hat es
 * keinen mehr (der Standort wurde gelöscht), ist `locationId` Pflicht. Ein Spiel im Regal bleibt, wo es ist.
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
					'Wähle einen Standort, an dem das Spiel wieder stehen soll.',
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

/** Löscht ein Spiel ohne Partien. Mit Partien bleibt nur das Archivieren. */
export function deleteGame(db: Database, accountId: number, id: number): void {
	db.transaction(() => {
		getGame(db, accountId, id);
		const played = db
			.prepare('SELECT 1 FROM plays WHERE account_id = ? AND game_id = ? LIMIT 1')
			.get(accountId, id);
		if (played) {
			throw new DomainError('conflict', 'Zu diesem Spiel gibt es Partien. Archiviere es stattdessen.');
		}
		db.prepare('DELETE FROM games WHERE id = ? AND account_id = ?').run(id, accountId);
	}).immediate();
}
