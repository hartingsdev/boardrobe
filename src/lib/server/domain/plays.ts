import { z } from 'zod';
import { todayInBerlin } from '#lib/games/dates.js';
import {
	MAX_PLAYERS_PER_PLAY,
	dateSchema,
	playInputPatchSchema,
	playInputSchema,
	textKey,
	type Play,
	type PlayInput,
	type PlayPatch
} from '#lib/games/types.js';
import type { Database } from '#lib/server/db.js';
import { DomainError, parseInput, strictFilters } from '#lib/server/domain/errors.js';
import { requireLocation } from '#lib/server/domain/locations.js';
import { createPlayer, requirePlayer } from '#lib/server/domain/players.js';

export type { Play, PlayInput, PlayPatch };

interface PlayRow {
	id: number;
	gameId: number;
	title: string;
	playedOn: string;
	locationId: number | null;
	locationName: string | null;
	note: string | null;
}

const SELECT = `SELECT p.id, p.game_id AS gameId, g.title, p.played_on AS playedOn,
	p.location_id AS locationId, p.location_name AS locationName, p.note
	FROM plays p JOIN games g ON g.id = p.game_id AND g.account_id = p.account_id`;

const NEWEST_FIRST = 'ORDER BY p.played_on DESC, p.created_at DESC, p.id DESC';

/** Hängt die Mitspieler an, deutsch nach Namen sortiert. */
function withPlayers(db: Database, accountId: number, rows: PlayRow[]): Play[] {
	if (rows.length === 0) return [];
	const links = db
		.prepare(
			`SELECT pp.play_id AS playId, pl.id, pl.name
			 FROM play_players pp JOIN players pl ON pl.id = pp.player_id AND pl.account_id = ?
			 WHERE pp.play_id IN (SELECT value FROM json_each(?))`
		)
		.all(accountId, JSON.stringify(rows.map((row) => row.id))) as {
		playId: number;
		id: number;
		name: string;
	}[];
	const byPlay = new Map<number, { id: number; name: string }[]>();
	for (const { playId, id, name } of links) {
		const list = byPlay.get(playId);
		if (list) list.push({ id, name });
		else byPlay.set(playId, [{ id, name }]);
	}
	const collator = new Intl.Collator('de');
	return rows.map((row) => ({
		id: row.id,
		game: { id: row.gameId, title: row.title },
		playedOn: row.playedOn,
		locationId: row.locationId,
		locationName: row.locationName,
		players: (byPlay.get(row.id) ?? []).sort(
			(a, b) => collator.compare(a.name, b.name) || a.id - b.id
		),
		note: row.note
	}));
}

/** Die Partie mit dieser Nummer im Konto. */
export function getPlay(db: Database, accountId: number, id: number): Play {
	const row = db.prepare(`${SELECT} WHERE p.id = ? AND p.account_id = ?`).get(id, accountId) as
		| PlayRow
		| undefined;
	if (!row) throw new DomainError('not_found', 'Diese Partie gibt es nicht.');
	return withPlayers(db, accountId, [row])[0];
}

function requireGame(
	db: Database,
	accountId: number,
	id: number
): { id: number; locationId: number | null } {
	const game = db
		.prepare('SELECT id, location_id AS locationId FROM games WHERE id = ? AND account_id = ?')
		.get(id, accountId) as { id: number; locationId: number | null } | undefined;
	if (!game) throw new DomainError('not_found', 'Dieses Spiel gibt es nicht.', 'gameId');
	return game;
}

/** Standort und sein jetziger Name; `null` für keinen Standort. */
function resolveLocation(
	db: Database,
	accountId: number,
	id: number | null
): { id: number | null; name: string | null } {
	if (id === null) return { id: null, name: null };
	return { id, name: requireLocation(db, accountId, id, 'locationId') };
}

function assertNotFuture(playedOn: string, now: Date): void {
	if (playedOn > todayInBerlin(now)) {
		throw new DomainError(
			'invalid',
			'Eine Partie kann nicht in der Zukunft liegen. Wähle heute oder einen früheren Tag.',
			'playedOn'
		);
	}
}

/**
 * Die Mitspieler aus Nummern und Namen: Nummern müssen zum Konto gehören, Namen werden über
 * `textKey` bestehenden Mitspielern zugeordnet oder (einmal je Name) neu angelegt. Wer doppelt
 * vorkommt, zählt einmal. Läuft in der Transaktion des Aufrufers, sodass ein späterer Fehler
 * auch die neuen Mitspieler zurücknimmt.
 */
function resolvePlayers(
	db: Database,
	accountId: number,
	playerIds: number[] = [],
	newPlayers: string[] = []
): number[] {
	const ids = new Set<number>();
	for (const id of playerIds) {
		requirePlayer(db, accountId, id, 'playerIds');
		ids.add(id);
	}
	const byKey = db.prepare('SELECT id FROM players WHERE account_id = ? AND name_key = ?');
	const toCreate = new Map<string, string>();
	for (const name of newPlayers) {
		const key = textKey(name);
		const existing = byKey.get(accountId, key) as { id: number } | undefined;
		if (existing) ids.add(existing.id);
		else if (!toCreate.has(key)) toCreate.set(key, name);
	}
	if (ids.size + toCreate.size > MAX_PLAYERS_PER_PLAY) {
		throw new DomainError(
			'invalid',
			`Eine Partie hat höchstens ${MAX_PLAYERS_PER_PLAY} Mitspieler.`,
			'newPlayers'
		);
	}
	for (const name of toCreate.values()) ids.add(createPlayer(db, accountId, name));
	return [...ids];
}

/** Ersetzt die Mitspieler der Partie. */
function setPlayers(db: Database, accountId: number, playId: number, playerIds: number[]): void {
	db.prepare(
		'DELETE FROM play_players WHERE play_id IN (SELECT id FROM plays WHERE id = ? AND account_id = ?)'
	).run(playId, accountId);
	const insert = db.prepare('INSERT INTO play_players (play_id, player_id) VALUES (?, ?)');
	for (const playerId of playerIds) insert.run(playId, playerId);
}

/**
 * Trägt eine Partie ein. Ohne Datum gilt heute (Berlin), ohne Standort der des Spiels; `null` lässt
 * den Standort leer. Der Standortname wird festgehalten und ändert sich nicht mehr, wenn der
 * Standort umbenannt oder gelöscht wird. Dieselbe `requestId` liefert die gespeicherte Partie,
 * ohne etwas zu ändern. Alles oder nichts: scheitert etwas, bleibt auch kein neuer Mitspieler.
 */
export function createPlay(db: Database, accountId: number, input: PlayInput, now: Date): Play {
	const data = parseInput(playInputSchema, input);
	return db
		.transaction(() => {
			if (data.requestId !== undefined) {
				const stored = db
					.prepare('SELECT id FROM plays WHERE account_id = ? AND request_id = ?')
					.get(accountId, data.requestId) as { id: number } | undefined;
				if (stored) return getPlay(db, accountId, stored.id);
			}
			const game = requireGame(db, accountId, data.gameId);
			const playedOn = data.playedOn ?? todayInBerlin(now);
			assertNotFuture(playedOn, now);
			const location = resolveLocation(
				db,
				accountId,
				data.locationId === undefined ? game.locationId : data.locationId
			);
			const playerIds = resolvePlayers(db, accountId, data.playerIds, data.newPlayers);

			const id = Number(
				db
					.prepare(
						`INSERT INTO plays (account_id, game_id, played_on, location_id, location_name, note,
						   request_id, created_at)
						 VALUES (?, ?, ?, ?, ?, ?, ?, ?)`
					)
					.run(
						accountId,
						game.id,
						playedOn,
						location.id,
						location.name,
						data.note ?? null,
						data.requestId ?? null,
						now.toISOString()
					).lastInsertRowid
			);
			setPlayers(db, accountId, id, playerIds);
			return getPlay(db, accountId, id);
		})
		.immediate();
}

const MAX_LIMIT = 500;
const LIMIT_MESSAGE = `Das Limit muss eine ganze Zahl von 1 bis ${MAX_LIMIT} sein.`;

/** Form der Suchfilter für Partien; REST und MCP leiten ihre Eingaben daraus ab. */
export const playListSchema = strictFilters({
	gameId: z
		.number({ error: 'Das Spiel muss eine Nummer sein.' })
		.int('Das Spiel muss eine Nummer sein.')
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
	/** Erster Tag, eingeschlossen. */
	from?: string;
	/** Letzter Tag, eingeschlossen. */
	to?: string;
	/** Höchstens so viele Partien: 100 ohne Angabe, 500 als Obergrenze. */
	limit?: number;
}

/** Prüft die Filter und baut daraus die Bedingung, die `listPlays` und `countPlays` gemeinsam brauchen. */
function playFilter(
	db: Database,
	accountId: number,
	query: PlayQuery
): { limit: number | undefined; where: string; params: (string | number)[] } {
	const q = parseInput(playListSchema, query);
	if (q.gameId !== undefined) requireGame(db, accountId, q.gameId);

	const where = ['p.account_id = ?'];
	const params: (string | number)[] = [accountId];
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
	return { limit: q.limit, where: where.join(' AND '), params };
}

/**
 * Die Partien des Kontos, neueste zuerst: nach Datum, am selben Tag nach dem Zeitpunkt des
 * Eintragens (zuletzt eingetragen zuerst), zuletzt nach Nummer. `countPlays` zählt dazu, wie viele
 * es ohne das Limit wären.
 */
export function listPlays(db: Database, accountId: number, query: PlayQuery): Play[] {
	const { limit, where, params } = playFilter(db, accountId, query);
	const rows = db
		.prepare(
			`${SELECT} WHERE ${where} ${NEWEST_FIRST} LIMIT ?`
		)
		.all(...params, limit ?? 100) as PlayRow[];
	return withPlayers(db, accountId, rows);
}

/** Die neuesten Partien des Kontos in der Reihenfolge von `listPlays`, ohne `limit` alle. */
export function newestPlays(db: Database, accountId: number, limit?: number): Play[] {
	const rows = db
		.prepare(`${SELECT} WHERE p.account_id = ? ${NEWEST_FIRST} LIMIT ?`)
		// Ein negatives Limit heißt in SQLite: keines.
		.all(accountId, limit ?? -1) as PlayRow[];
	return withPlayers(db, accountId, rows);
}

/** Ein Tag mit Partien: wie viele, und das Spiel der neuesten. */
export interface PlayDay {
	day: string;
	gameId: number;
	count: number;
}

/** Die Tage ab `from`, an denen gespielt wurde, neueste zuerst. */
export function playDays(db: Database, accountId: number, from: string): PlayDay[] {
	const rows = db
		.prepare(`SELECT p.played_on AS day, p.game_id AS gameId FROM plays p WHERE p.account_id = ? AND p.played_on >= ? ${NEWEST_FIRST}`)
		.all(accountId, from) as Omit<PlayDay, 'count'>[];
	const days: PlayDay[] = [];
	for (const row of rows) {
		const last = days.at(-1);
		if (last?.day === row.day) last.count += 1;
		else days.push({ ...row, count: 1 });
	}
	return days;
}

/** Wie viele Partien zu den Filtern von `listPlays` passen, ohne Rücksicht auf das Limit. */
export function countPlays(db: Database, accountId: number, query: PlayQuery): number {
	const { where, params } = playFilter(db, accountId, query);
	const row = db
		.prepare(`SELECT COUNT(*) AS n FROM plays p WHERE ${where}`)
		.get(...params) as { n: number };
	return row.n;
}

/**
 * Ändert die genannten Angaben einer Partie. Nennt die Änderung `playerIds` oder `newPlayers`, ist
 * ihre Vereinigung die vollständige neue Liste der Mitspieler. Ohne `locationId` bleiben Standort
 * und Name. Mit `locationId: null` werden beide geleert, auch wenn der Standort schon gelöscht ist
 * und nur der Name geblieben war. Eine andere Nummer hält den jetzigen Namen des neuen Standorts
 * fest; dieselbe Nummer lässt den alten Namen stehen. Die `requestId` gehört nur zum Eintragen und
 * lässt sich nicht ändern.
 */
export function updatePlay(
	db: Database,
	accountId: number,
	id: number,
	patch: PlayPatch,
	now: Date = new Date()
): Play {
	return db
		.transaction(() => {
			const current = db
				.prepare('SELECT location_id AS locationId FROM plays WHERE id = ? AND account_id = ?')
				.get(id, accountId) as { locationId: number | null } | undefined;
			if (!current) throw new DomainError('not_found', 'Diese Partie gibt es nicht.');
			const data = parseInput(playInputPatchSchema, patch);

			const set: string[] = [];
			const params: (string | number | null)[] = [];
			if (data.gameId !== undefined) {
				requireGame(db, accountId, data.gameId);
				set.push('game_id = ?');
				params.push(data.gameId);
			}
			if (data.playedOn !== undefined) {
				assertNotFuture(data.playedOn, now);
				set.push('played_on = ?');
				params.push(data.playedOn);
			}
			const { locationId } = data;
			if (locationId !== undefined && (locationId === null || locationId !== current.locationId)) {
				const location = resolveLocation(db, accountId, locationId);
				set.push('location_id = ?', 'location_name = ?');
				params.push(location.id, location.name);
			}
			if (data.note !== undefined) {
				set.push('note = ?');
				params.push(data.note);
			}
			const replacePlayers = data.playerIds !== undefined || data.newPlayers !== undefined;
			const playerIds = replacePlayers
				? resolvePlayers(db, accountId, data.playerIds, data.newPlayers)
				: [];

			if (set.length > 0) {
				db.prepare(`UPDATE plays SET ${set.join(', ')} WHERE id = ? AND account_id = ?`).run(
					...params,
					id,
					accountId
				);
			}
			if (replacePlayers) setPlayers(db, accountId, id, playerIds);
			return getPlay(db, accountId, id);
		})
		.immediate();
}

export function deletePlay(db: Database, accountId: number, id: number): void {
	db.transaction(() => {
		getPlay(db, accountId, id);
		db.prepare('DELETE FROM plays WHERE id = ? AND account_id = ?').run(id, accountId);
	}).immediate();
}
