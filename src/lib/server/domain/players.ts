import { dayText } from '#lib/shared/dates.js';
import { nameSchema, textKey } from '#lib/shared/types.js';
import type { Database } from '#lib/server/db.js';
import { DomainError, parseInput } from '#lib/server/domain/errors.js';
import { accountOf, type Owner } from '#lib/server/scope.js';

export interface Player {
	id: number;
	name: string;
}

/** A player including those who were taken off the list; they stay in plays and games. */
export interface KnownPlayer extends Player {
	regular: boolean;
}

/** Throws `not_found` if the player does not belong to the account or does not exist. */
export function requirePlayer(db: Database, owner: Owner, id: number, field?: string): void {
	const found =
		Number.isSafeInteger(id) &&
		db.prepare('SELECT 1 FROM players WHERE id = ? AND account_id = ?').get(id, accountOf(owner)) !==
			undefined;
	if (!found) throw new DomainError('not_found', 'This player doesn’t exist.', field);
}

function assertNameFree(db: Database, owner: Owner, name: string, exceptId: number): void {
	const taken = db
		.prepare('SELECT retired_at AS retiredAt FROM players WHERE account_id = ? AND name_key = ? AND id <> ?')
		.get(accountOf(owner), textKey(name), exceptId) as { retiredAt: string | null } | undefined;
	if (taken) {
		const where = taken.retiredAt === null ? '' : ' It is no longer on the list, but still in old plays.';
		throw new DomainError('conflict', `There is already a player called “${name}”.${where}`, 'name');
	}
}

/** Everybody the account knows, also those who were taken off the list, sorted by name. */
export function allPlayers(db: Database, owner: Owner): KnownPlayer[] {
	const rows = db
		.prepare('SELECT id, name, retired_at IS NULL AS regular FROM players WHERE account_id = ?')
		.all(accountOf(owner)) as (Player & { regular: number })[];
	const collator = new Intl.Collator('en');
	return rows
		.map((row) => ({ ...row, regular: row.regular === 1 }))
		.sort((a, b) => collator.compare(a.name, b.name) || a.id - b.id);
}

const only = (players: KnownPlayer[], regular: boolean): Player[] =>
	players.filter((player) => player.regular === regular).map(({ id, name }) => ({ id, name }));

/** The regular players of the account, sorted by name. */
export const listPlayers = (db: Database, owner: Owner): Player[] => only(allPlayers(db, owner), true);

/** Those who were taken off the list, sorted by name. */
export const formerPlayers = (db: Database, owner: Owner): Player[] => only(allPlayers(db, owner), false);

/** The regular players of the account, those who played most recently first, then by name. */
export function playersByLastPlay(db: Database, owner: Owner): Player[] {
	const rows = db
		.prepare(
			`SELECT pp.player_id AS id, MAX(p.played_on) AS lastPlayed
			 FROM play_players pp JOIN plays p ON p.id = pp.play_id
			 WHERE p.account_id = ? GROUP BY pp.player_id`
		)
		.all(accountOf(owner)) as { id: number; lastPlayed: string }[];
	const last = new Map(rows.map(({ id, lastPlayed }) => [id, lastPlayed]));
	const value = ({ id }: Player) => last.get(id) ?? '';
	// `sort` is stable: ties stay in the order of the names.
	return listPlayers(db, owner).sort((a, b) =>
		value(a) < value(b) ? 1 : value(a) > value(b) ? -1 : 0
	);
}

/** Adds a regular player. Whoever was taken off the list under this name comes back to it. */
export function createPlayer(db: Database, owner: Owner, name: string): number {
	const clean = parseInput(nameSchema, name, 'name');
	return db
		.transaction(() => {
			const former = db
				.prepare('SELECT id FROM players WHERE account_id = ? AND name_key = ? AND retired_at IS NOT NULL')
				.pluck()
				.get(accountOf(owner), textKey(clean)) as number | undefined;
			if (former !== undefined) {
				setRegular(db, owner, former, true);
				return former;
			}
			assertNameFree(db, owner, clean, 0);
			return Number(
				db
					.prepare('INSERT INTO players (account_id, name, name_key) VALUES (?, ?, ?)')
					.run(accountOf(owner), clean, textKey(clean)).lastInsertRowid
			);
		})
		.immediate();
}

/**
 * Takes a player off the list or puts them back on it. Plays and games keep the player either way; they are
 * only no longer offered.
 */
export function setRegular(db: Database, owner: Owner, id: number, regular: boolean): void {
	db.transaction(() => {
		requirePlayer(db, owner, id);
		db.prepare(
			`UPDATE players SET retired_at = ${regular ? 'NULL' : "COALESCE(retired_at, strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))"}
			 WHERE id = ? AND account_id = ?`
		).run(id, accountOf(owner));
	}).immediate();
}

/** The player with this name, on the list or not. */
export function playerByName(db: Database, owner: Owner, name: string): number | undefined {
	return db
		.prepare('SELECT id FROM players WHERE account_id = ? AND name_key = ?')
		.pluck()
		.get(accountOf(owner), textKey(name)) as number | undefined;
}

/**
 * The players from ids and names: ids have to belong to the account, names are matched to existing
 * players through `textKey` or created (once per name). Anyone who appears twice counts once, and there are
 * at most `limit.max` of them. `limit` also names the fields for errors. Runs in the caller's transaction, so that a later error also undoes the
 * new players.
 */
export function resolvePlayers(
	db: Database,
	owner: Owner,
	playerIds: number[] = [],
	newPlayers: string[] = [],
	limit: { ids: string; names: string; max: number; tooMany: string }
): number[] {
	const ids = new Set<number>();
	for (const id of playerIds) {
		requirePlayer(db, owner, id, limit.ids);
		ids.add(id);
	}
	const toCreate = new Map<string, string>();
	for (const name of newPlayers) {
		const key = textKey(name);
		const existing = playerByName(db, owner, name);
		if (existing !== undefined) ids.add(existing);
		else if (!toCreate.has(key)) toCreate.set(key, name);
	}
	if (ids.size + toCreate.size > limit.max) throw new DomainError('invalid', limit.tooMany, limit.names);
	for (const name of toCreate.values()) ids.add(createPlayer(db, owner, name));
	return [...ids];
}

/**
 * Removes guests from plays in which a player has the same name: by the rules of a play that is the same person, and
 * the player stays. A win of the guest goes to the player. `where` is one play or everything one player played.
 */
export function dropDoubleGuests(
	db: Database,
	owner: Owner,
	where: { playId: number } | { playerId: number }
): void {
	const [column, id] = 'playId' in where ? ['play_id', where.playId] : ['player_id', where.playerId];
	// Matched here and not in SQL, which would compare every player of a big round with every guest.
	const seated = db
		.prepare(
			`SELECT pp.play_id AS playId, pp.player_id AS playerId, pl.name_key AS key
			 FROM play_players pp JOIN plays p ON p.id = pp.play_id AND p.account_id = ?
			 JOIN players pl ON pl.id = pp.player_id AND pl.account_id = p.account_id
			 WHERE pp.${column} = ?`
		)
		.all(accountOf(owner), id) as { playId: number; playerId: number; key: string }[];
	const players = new Map(seated.map(({ playId, playerId, key }) => [`${playId} ${key}`, playerId]));
	const visitors = db
		.prepare(
			`SELECT pg.id AS guestId, pg.won, pg.play_id AS playId, pg.name
			 FROM play_guests pg JOIN plays p ON p.id = pg.play_id AND p.account_id = ?
			 WHERE p.id IN (SELECT play_id FROM play_players WHERE ${column} = ?)`
		)
		.all(accountOf(owner), id) as { guestId: number; won: number; playId: number; name: string }[];
	const doubled = visitors.flatMap(({ name, ...guest }) => {
		const playerId = players.get(`${guest.playId} ${textKey(name)}`);
		return playerId === undefined ? [] : [{ ...guest, playerId }];
	});
	const mine = 'play_id IN (SELECT id FROM plays WHERE id = ? AND account_id = ?)';
	const win = db.prepare(`UPDATE play_players SET won = 1 WHERE player_id = ? AND ${mine}`);
	const drop = db.prepare(`DELETE FROM play_guests WHERE id = ? AND ${mine}`);
	for (const { guestId, won, playId, playerId } of doubled) {
		if (won) win.run(playerId, playId, accountOf(owner));
		drop.run(guestId, playId, accountOf(owner));
	}
}

/**
 * Gives a player another name, also in all plays. Not the name of a guest from one of their own plays: two people
 * sat at that table, and with the same name they would become one.
 */
export function renamePlayer(db: Database, owner: Owner, id: number, name: string): void {
	db.transaction(() => {
		requirePlayer(db, owner, id);
		const clean = parseInput(nameSchema, name, 'name');
		assertNameFree(db, owner, clean, id);
		// Plays stored earlier can contain the player as a guest as well; under the new name they would be two.
		dropDoubleGuests(db, owner, { playerId: id });
		const met = db
			.prepare(
				`SELECT g.title, p.played_on AS playedOn
				 FROM play_players pp JOIN plays p ON p.id = pp.play_id AND p.account_id = ?
				 JOIN games g ON g.id = p.game_id AND g.account_id = p.account_id
				 JOIN play_guests pg ON pg.play_id = pp.play_id
				 WHERE pp.player_id = ? AND text_key(pg.name) = ? ORDER BY p.played_on DESC, p.id DESC LIMIT 1`
			)
			.get(accountOf(owner), id, textKey(clean)) as { title: string; playedOn: string } | undefined;
		if (met) {
			throw new DomainError(
				'conflict',
				`A guest called “${clean}” played “${met.title}” on ${dayText(met.playedOn)} together with this player. Change that play first or choose another name.`,
				'name'
			);
		}
		db.prepare('UPDATE players SET name = ?, name_key = ? WHERE id = ? AND account_id = ?').run(
			clean,
			textKey(clean),
			id,
			accountOf(owner)
		);
	}).immediate();
}

/** Deletes a player without plays; with plays, renaming is the only option. */
export function deletePlayer(db: Database, owner: Owner, id: number): void {
	db.transaction(() => {
		requirePlayer(db, owner, id);
		const played = db
			.prepare(
				`SELECT 1 FROM play_players pp JOIN plays p ON p.id = pp.play_id
				 WHERE pp.player_id = ? AND p.account_id = ? LIMIT 1`
			)
			.get(id, accountOf(owner));
		if (played) {
			throw new DomainError(
				'conflict',
				'This player appears in logged plays. Take them off the list instead; the plays keep the name.'
			);
		}
		db.prepare('DELETE FROM players WHERE id = ? AND account_id = ?').run(id, accountOf(owner));
	}).immediate();
}
