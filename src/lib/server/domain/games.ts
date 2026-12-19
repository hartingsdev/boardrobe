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
import { removeImageFiles, type ImageConfig } from '#lib/server/images.js';

const COLUMNS = `id, title, location_id AS locationId, min_players AS minPlayers,
	max_players AS maxPlayers, best_players AS bestPlayers, poor_players AS poorPlayers,
	min_minutes AS minMinutes, max_minutes AS maxMinutes, complexity, tags, estimated, note, color,
	played_before AS playedBefore, image_id AS imageId, archived_at AS archivedAt`;

type GameRow = Omit<Game, 'tags' | 'estimated' | 'playedBefore' | 'bestPlayers' | 'poorPlayers'> & {
	tags: string;
	estimated: string;
	playedBefore: number | null;
	bestPlayers: string;
	poorPlayers: string;
};

function toGame(row: GameRow): Game {
	return {
		...row,
		bestPlayers: JSON.parse(row.bestPlayers) as number[],
		poorPlayers: JSON.parse(row.poorPlayers) as number[],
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

/** Listen (Schlagwörter, empfohlene Spielerzahl) haben einen Wert, sobald sie nicht leer sind. */
const hasValue = (game: Pick<Game, Estimable>, field: Estimable): boolean => {
	const value = game[field];
	return Array.isArray(value) ? value.length > 0 : value !== null;
};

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

type PlayerFields = Pick<Game, 'minPlayers' | 'maxPlayers' | 'bestPlayers' | 'poorPlayers'>;
type ListField = 'bestPlayers' | 'poorPlayers';

const LIST_NAMES: Record<ListField, string> = {
	bestPlayers: 'am besten mit',
	poorPlayers: 'eher nicht mit'
};

const and = new Intl.ListFormat('de', { type: 'conjunction' });
/** „die 5“ oder „die 5 und die 6“. */
const these = (list: number[]) => and.format(list.map((count) => `die ${count}`));
const capitalized = (text: string) => text.charAt(0).toUpperCase() + text.slice(1);
const verb = (list: number[], one: string, many: string) => (list.length === 1 ? one : many);

/**
 * Keine Personenzahl steht in beiden Listen, und wo die erlaubte Spielerzahl bekannt ist, liegen
 * alle Zahlen darin (auch bei nur einer bekannten Grenze). `changed` nennt die Felder, die die
 * Anfrage ändert; der Fehler nennt das Feld, das die Person gerade ändert: bei einer Zahl außerhalb
 * der Grenzen die Liste, wenn sie geändert wird, sonst die Grenze, und bei einer Zahl in beiden Listen
 * die geänderte Liste. Beim Anlegen zählt alles als geändert. Bei mehreren Verstößen kommt der erste:
 * erst die Grenzen (je Liste), dann die Überschneidung.
 */
function checkPlayerLists(game: PlayerFields, changed: ReadonlySet<keyof PlayerFields>): void {
	const { minPlayers, maxPlayers } = game;
	for (const field of ['bestPlayers', 'poorPlayers'] as const) {
		const tooHigh = maxPlayers === null ? [] : game[field].filter((count) => count > maxPlayers);
		const tooLow = minPlayers === null ? [] : game[field].filter((count) => count < minPlayers);
		const name = `„${LIST_NAMES[field]}“`;
		const listChanged = changed.has(field);
		if (tooHigh.length > 0) {
			throw new DomainError(
				'invalid',
				listChanged
					? `Bei ${name} ${verb(tooHigh, 'passt', 'passen')} ${these(tooHigh)} nicht: Das Spiel erlaubt höchstens ${maxPlayers} Personen.`
					: `Die höchste Spielerzahl (${maxPlayers}) passt nicht zu ${name}: Dort ${verb(tooHigh, 'steht', 'stehen')} ${these(tooHigh)}. Nimm sie dort heraus oder erhöhe die Spielerzahl.`,
				listChanged ? field : 'maxPlayers'
			);
		}
		if (tooLow.length > 0) {
			throw new DomainError(
				'invalid',
				listChanged
					? `Bei ${name} ${verb(tooLow, 'passt', 'passen')} ${these(tooLow)} nicht: Das Spiel erlaubt mindestens ${minPlayers} Personen.`
					: `Die niedrigste Spielerzahl (${minPlayers}) passt nicht zu ${name}: Dort ${verb(tooLow, 'steht', 'stehen')} ${these(tooLow)}. Nimm sie dort heraus oder senke die Spielerzahl.`,
				listChanged ? field : 'minPlayers'
			);
		}
	}
	const both = game.bestPlayers.filter((count) => game.poorPlayers.includes(count));
	if (both.length > 0) {
		const [best, poor] = [LIST_NAMES.bestPlayers, LIST_NAMES.poorPlayers];
		throw new DomainError(
			'invalid',
			`${capitalized(these(both))} ${verb(both, 'steht', 'stehen')} bei „${best}“ und bei „${poor}“. Eine Personenzahl gehört nur in eine der Listen.`,
			changed.has('poorPlayers') ? 'poorPlayers' : 'bestPlayers'
		);
	}
}

/**
 * Ein Spiel, wie REST, MCP und der Export es zeigen: ein eigenes Bild kommt nur als Ja oder Nein vor, ohne
 * Kennung (die gehört zur Oberfläche, die das Bild als Seite im eigenen Konto öffnet).
 */
export type PublicGame = Omit<Game, 'imageId'> & { hasImage: boolean };
export function publicGame({ imageId, ...game }: Game): PublicGame {
	return { ...game, hasImage: imageId !== null };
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
				bestPlayers: data.bestPlayers ?? [],
				poorPlayers: data.poorPlayers ?? [],
				minMinutes: data.minMinutes ?? null,
				maxMinutes: data.maxMinutes ?? null,
				complexity: data.complexity ?? null,
				tags: uniqueTags(data.tags ?? [])
			};
			checkRanges(game);
			checkPlayerLists(game, new Set(['minPlayers', 'maxPlayers', 'bestPlayers', 'poorPlayers']));
			const estimated = markEstimated(data.estimated ?? [], game);
			const { lastInsertRowid } = db
				.prepare(
					`INSERT INTO games (account_id, title, title_key, location_id, min_players, max_players,
					   best_players, poor_players, min_minutes, max_minutes, complexity, tags, estimated, note,
					   color, played_before)
					 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
				)
				.run(
					accountId,
					data.title,
					textKey(data.title),
					data.locationId,
					game.minPlayers,
					game.maxPlayers,
					JSON.stringify(game.bestPlayers),
					JSON.stringify(game.poorPlayers),
					game.minMinutes,
					game.maxMinutes,
					game.complexity,
					JSON.stringify(game.tags),
					JSON.stringify(estimated),
					data.note ?? null,
					data.color ?? null,
					data.playedBefore === undefined || data.playedBefore === null
						? null
						: Number(data.playedBefore)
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
 * sein und die Zahl einschließen. Das gleiche Urteil fällt der Regalfilter (`buildShelves`); er zeigt
 * nur Spiele mit unbekannter Angabe unter „Angaben fehlen“, statt sie wegzulassen. Die Listen der
 * empfohlenen Spielerzahl sind kein Filter: Sie ordnen nur das Regal.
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

			db.prepare(
				`UPDATE games SET title = ?, title_key = ?, location_id = ?, min_players = ?, max_players = ?,
				   best_players = ?, poor_players = ?, min_minutes = ?, max_minutes = ?, complexity = ?, tags = ?,
				   estimated = ?, note = ?, color = ?, played_before = ?
				 WHERE id = ? AND account_id = ?`
			).run(
				next.title,
				textKey(next.title),
				next.locationId,
				next.minPlayers,
				next.maxPlayers,
				JSON.stringify(next.bestPlayers),
				JSON.stringify(next.poorPlayers),
				next.minMinutes,
				next.maxMinutes,
				next.complexity,
				JSON.stringify(next.tags),
				JSON.stringify(next.estimated),
				next.note,
				next.color,
				next.playedBefore === null ? null : Number(next.playedBefore),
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

/**
 * Löscht ein Spiel ohne Partien. Mit Partien bleibt nur das Archivieren. Sein Bild verschwindet mit:
 * Die Dateien werden erst gelöscht, wenn die Datenbank geändert ist. Das Archivieren behält sie.
 */
export function deleteGame(db: Database, config: ImageConfig, accountId: number, id: number): void {
	const imageId = db
		.transaction(() => {
			const game = getGame(db, accountId, id);
			const played = db
				.prepare('SELECT 1 FROM plays WHERE account_id = ? AND game_id = ? LIMIT 1')
				.get(accountId, id);
			if (played) {
				throw new DomainError('conflict', 'Zu diesem Spiel gibt es Partien. Archiviere es stattdessen.');
			}
			db.prepare('DELETE FROM games WHERE id = ? AND account_id = ?').run(id, accountId);
			return game.imageId;
		})
		.immediate();
	removeImageFiles(config, accountId, imageId);
}
