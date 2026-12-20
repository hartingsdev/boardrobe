import { nameSchema, textKey } from '#lib/games/types.js';
import type { Database } from '#lib/server/db.js';
import { DomainError, parseInput } from '#lib/server/domain/errors.js';

export interface Player {
	id: number;
	name: string;
}

/** Throws `not_found` if the player does not belong to the account or does not exist. */
export function requirePlayer(db: Database, accountId: number, id: number, field?: string): void {
	const found =
		Number.isSafeInteger(id) &&
		db.prepare('SELECT 1 FROM players WHERE id = ? AND account_id = ?').get(id, accountId) !==
			undefined;
	if (!found) throw new DomainError('not_found', 'This player doesn’t exist.', field);
}

function assertNameFree(db: Database, accountId: number, name: string, exceptId: number): void {
	const taken = db
		.prepare('SELECT 1 FROM players WHERE account_id = ? AND name_key = ? AND id <> ?')
		.get(accountId, textKey(name), exceptId);
	if (taken) throw new DomainError('conflict', `There is already a player called “${name}”.`, 'name');
}

/** The players of the account, sorted by name. */
export function listPlayers(db: Database, accountId: number): Player[] {
	const rows = db
		.prepare('SELECT id, name FROM players WHERE account_id = ?')
		.all(accountId) as Player[];
	const collator = new Intl.Collator('en');
	return rows.sort((a, b) => collator.compare(a.name, b.name) || a.id - b.id);
}

/** The players of the account, those who played most recently first, then by name. */
export function playersByLastPlay(db: Database, accountId: number): Player[] {
	const rows = db
		.prepare(
			`SELECT pp.player_id AS id, MAX(p.played_on) AS lastPlayed
			 FROM play_players pp JOIN plays p ON p.id = pp.play_id
			 WHERE p.account_id = ? GROUP BY pp.player_id`
		)
		.all(accountId) as { id: number; lastPlayed: string }[];
	const last = new Map(rows.map(({ id, lastPlayed }) => [id, lastPlayed]));
	const value = ({ id }: Player) => last.get(id) ?? '';
	// `sort` is stable: ties stay in the order of the names.
	return listPlayers(db, accountId).sort((a, b) =>
		value(a) < value(b) ? 1 : value(a) > value(b) ? -1 : 0
	);
}

export function createPlayer(db: Database, accountId: number, name: string): number {
	const clean = parseInput(nameSchema, name, 'name');
	return db
		.transaction(() => {
			assertNameFree(db, accountId, clean, 0);
			return Number(
				db
					.prepare('INSERT INTO players (account_id, name, name_key) VALUES (?, ?, ?)')
					.run(accountId, clean, textKey(clean)).lastInsertRowid
			);
		})
		.immediate();
}

/** Both lists of players, of a play or of those who can explain a game, have at most this many entries. */
const MAX_IN_LIST = 50;

/**
 * The players from ids and names: ids have to belong to the account, names are matched to existing
 * players through `textKey` or created (once per name). Anyone who appears twice counts once. `fields`
 * names the fields for errors. Runs in the caller's transaction, so that a later error also undoes the
 * new players.
 */
export function resolvePlayers(
	db: Database,
	accountId: number,
	playerIds: number[] = [],
	newPlayers: string[] = [],
	fields: { ids: string; names: string; tooMany: string }
): number[] {
	const ids = new Set<number>();
	for (const id of playerIds) {
		requirePlayer(db, accountId, id, fields.ids);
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
	if (ids.size + toCreate.size > MAX_IN_LIST) throw new DomainError('invalid', fields.tooMany, fields.names);
	for (const name of toCreate.values()) ids.add(createPlayer(db, accountId, name));
	return [...ids];
}

export function renamePlayer(db: Database, accountId: number, id: number, name: string): void {
	db.transaction(() => {
		requirePlayer(db, accountId, id);
		const clean = parseInput(nameSchema, name, 'name');
		assertNameFree(db, accountId, clean, id);
		db.prepare('UPDATE players SET name = ?, name_key = ? WHERE id = ? AND account_id = ?').run(
			clean,
			textKey(clean),
			id,
			accountId
		);
	}).immediate();
}

/** Deletes a player without plays; with plays, renaming is the only option. */
export function deletePlayer(db: Database, accountId: number, id: number): void {
	db.transaction(() => {
		requirePlayer(db, accountId, id);
		const played = db
			.prepare(
				`SELECT 1 FROM play_players pp JOIN plays p ON p.id = pp.play_id
				 WHERE pp.player_id = ? AND p.account_id = ? LIMIT 1`
			)
			.get(id, accountId);
		if (played) {
			throw new DomainError(
				'conflict',
				'This player appears in logged plays. You can rename the player, but not delete them.'
			);
		}
		db.prepare('DELETE FROM players WHERE id = ? AND account_id = ?').run(id, accountId);
	}).immediate();
}
