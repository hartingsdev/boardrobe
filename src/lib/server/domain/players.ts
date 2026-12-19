import { nameSchema, textKey } from '#lib/games/types.js';
import type { Database } from '#lib/server/db.js';
import { DomainError, parseInput } from '#lib/server/domain/errors.js';

export interface Player {
	id: number;
	name: string;
}

/** Wirft `not_found`, wenn der Mitspieler nicht zum Konto gehört oder es ihn nicht gibt. */
export function requirePlayer(db: Database, accountId: number, id: number, field?: string): void {
	const found =
		Number.isSafeInteger(id) &&
		db.prepare('SELECT 1 FROM players WHERE id = ? AND account_id = ?').get(id, accountId) !==
			undefined;
	if (!found) throw new DomainError('not_found', 'Diesen Mitspieler gibt es nicht.', field);
}

function assertNameFree(db: Database, accountId: number, name: string, exceptId: number): void {
	const taken = db
		.prepare('SELECT 1 FROM players WHERE account_id = ? AND name_key = ? AND id <> ?')
		.get(accountId, textKey(name), exceptId);
	if (taken) throw new DomainError('conflict', `Es gibt schon einen Mitspieler „${name}“.`, 'name');
}

/** Die Mitspieler des Kontos, deutsch nach Namen sortiert. */
export function listPlayers(db: Database, accountId: number): Player[] {
	const rows = db
		.prepare('SELECT id, name FROM players WHERE account_id = ?')
		.all(accountId) as Player[];
	const collator = new Intl.Collator('de');
	return rows.sort((a, b) => collator.compare(a.name, b.name) || a.id - b.id);
}

/** Die Mitspieler des Kontos, zuletzt dabei Gewesene zuerst, dann nach Namen. */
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
	// `sort` ist stabil: Bei Gleichstand bleibt die Reihenfolge nach Namen.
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

/** Löscht einen Mitspieler ohne Partien; mit Partien bleibt nur das Umbenennen. */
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
				'Dieser Mitspieler hat Partien. Du kannst ihn umbenennen, aber nicht löschen.'
			);
		}
		db.prepare('DELETE FROM players WHERE id = ? AND account_id = ?').run(id, accountId);
	}).immediate();
}
