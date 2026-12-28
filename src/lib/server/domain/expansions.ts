import { expansionInputPatchSchema, expansionInputSchema } from '#lib/shared/schemas.js';
import { textKey, type Expansion, type ExpansionInput } from '#lib/shared/types.js';
import { compareNames } from '#lib/texts/formats.js';
import { problem } from '#lib/texts/problem.js';
import type { Database } from '#lib/server/db.js';
import { checkAll, DomainError, parseInput } from '#lib/server/domain/errors.js';
import { checkRanges } from '#lib/server/domain/ranges.js';
import { accountOf, type Owner } from '#lib/server/scope.js';

/** The expansions of the game in the row of `games`, as a JSON array for `sortExpansions`. */
export const EXPANSIONS_JSON = `(SELECT json_group_array(json_object(
		'id', e.id, 'name', e.name, 'year', e.year, 'rulesUrl', e.rules_url,
		'minPlayers', e.min_players, 'maxPlayers', e.max_players,
		'minMinutes', e.min_minutes, 'maxMinutes', e.max_minutes))
	FROM expansions e WHERE e.game_id = games.id AND e.account_id = games.account_id)`;

/** By year, unknown ones last, then by name. */
export const sortExpansions = (expansions: Expansion[]): Expansion[] =>
	expansions.sort(
		(a, b) =>
			(a.year ?? Infinity) - (b.year ?? Infinity) || compareNames(a.name, b.name) || a.id - b.id
	);

/** The expansion with this id in the account. */
export function getExpansion(db: Database, owner: Owner, id: number): Expansion & { gameId: number } {
	const row = db
		.prepare(
			`SELECT id, game_id AS gameId, name, year, rules_url AS rulesUrl, min_players AS minPlayers,
			   max_players AS maxPlayers, min_minutes AS minMinutes, max_minutes AS maxMinutes
			 FROM expansions WHERE id = ? AND account_id = ?`
		)
		.get(id, accountOf(owner)) as (Expansion & { gameId: number }) | undefined;
	if (!row) throw new DomainError('not_found', problem('expansionMissing'));
	return row;
}

function assertNameFree(db: Database, owner: Owner, gameId: number, name: string, exceptId: number, field: string) {
	const taken = db
		.prepare('SELECT 1 FROM expansions WHERE account_id = ? AND game_id = ? AND name_key = ? AND id <> ?')
		.get(accountOf(owner), gameId, textKey(name), exceptId);
	if (taken) {
		throw new DomainError('conflict', problem('expansionNameTaken', name), field);
	}
}

/** The rules of an expansion, for what is left of an input with mistakes. */
function checkRest(
	db: Database,
	owner: Owner,
	gameId: number,
	name: string | undefined,
	exceptId: number,
	{ minPlayers, maxPlayers, minMinutes, maxMinutes }: Partial<ExpansionInput>
): void {
	checkAll(
		() => {
			if (name !== undefined) assertNameFree(db, owner, gameId, name, exceptId, 'name');
		},
		() =>
			checkRanges({
				minPlayers: minPlayers ?? null,
				maxPlayers: maxPlayers ?? null,
				minMinutes: minMinutes ?? null,
				maxMinutes: maxMinutes ?? null
			})
	);
}

/**
 * Adds a checked expansion to a game of the account, inside the transaction of the caller. `listField`
 * names the list the expansion comes from; errors then name that field.
 */
export function insertExpansion(
	db: Database,
	owner: Owner,
	gameId: number,
	data: ExpansionInput,
	listField?: string
): number {
	const expansion = {
		minPlayers: data.minPlayers ?? null,
		maxPlayers: data.maxPlayers ?? null,
		minMinutes: data.minMinutes ?? null,
		maxMinutes: data.maxMinutes ?? null
	};
	checkAll(
		() => assertNameFree(db, owner, gameId, data.name, 0, listField ?? 'name'),
		() => {
			try {
				checkRanges(expansion);
			} catch (error) {
				if (!(error instanceof DomainError) || !error.problem || listField === undefined) throw error;
				throw new DomainError(error.code, problem('inExpansion', { name: data.name, problem: error.problem }), listField);
			}
		}
	);
	return Number(
		db
			.prepare(
				`INSERT INTO expansions (account_id, game_id, name, name_key, year, rules_url, min_players,
				   max_players, min_minutes, max_minutes)
				 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`
			)
			.run(
				accountOf(owner),
				gameId,
				data.name,
				textKey(data.name),
				data.year ?? null,
				data.rulesUrl ?? null,
				expansion.minPlayers,
				expansion.maxPlayers,
				expansion.minMinutes,
				expansion.maxMinutes
			).lastInsertRowid
	);
}

/** Adds an expansion to a game. Its name exists only once per game. */
export function createExpansion(
	db: Database,
	owner: Owner,
	gameId: number,
	input: ExpansionInput
): Expansion & { gameId: number } {
	return db
		.transaction(() => {
			if (!db.prepare('SELECT 1 FROM games WHERE id = ? AND account_id = ?').get(gameId, accountOf(owner))) {
				throw new DomainError('not_found', problem('gameMissing'));
			}
			const data = parseInput(expansionInputSchema, input, undefined, {
				partial: expansionInputPatchSchema,
				check: (valid) => checkRest(db, owner, gameId, valid.name, 0, valid)
			});
			return getExpansion(db, owner, insertExpansion(db, owner, gameId, data));
		})
		.immediate();
}

/** Changes the given details. A new name also applies to the plays in which the expansion was used. */
export function updateExpansion(
	db: Database,
	owner: Owner,
	id: number,
	patch: Partial<ExpansionInput>
): Expansion & { gameId: number } {
	return db
		.transaction(() => {
			const current = getExpansion(db, owner, id);
			const changes = Object.fromEntries(
				Object.entries(
					parseInput(expansionInputPatchSchema, patch, undefined, {
						partial: expansionInputPatchSchema,
						check: (valid, wrong) => {
							const unread = Object.fromEntries([...wrong].map((field) => [field, null]));
							checkRest(db, owner, current.gameId, valid.name, id, { ...current, ...valid, ...unread });
						}
					})
				).filter(([, value]) => value !== undefined)
			) as Partial<ExpansionInput>;
			const next = { ...current, ...changes };
			checkAll(
				() => assertNameFree(db, owner, current.gameId, next.name, id, 'name'),
				() => checkRanges(next)
			);
			db.prepare(
				`UPDATE expansions SET name = ?, name_key = ?, year = ?, rules_url = ?, min_players = ?,
				   max_players = ?, min_minutes = ?, max_minutes = ?
				 WHERE id = ? AND account_id = ?`
			).run(
				next.name,
				textKey(next.name),
				next.year,
				next.rulesUrl,
				next.minPlayers,
				next.maxPlayers,
				next.minMinutes,
				next.maxMinutes,
				id,
				accountOf(owner)
			);
			db.prepare(
				`UPDATE play_expansions SET name = ? WHERE expansion_id = ?
				   AND play_id IN (SELECT id FROM plays WHERE account_id = ?)`
			).run(next.name, id, accountOf(owner));
			return getExpansion(db, owner, id);
		})
		.immediate();
}

/** Deletes an expansion. Plays in which it was used keep its name. */
export function deleteExpansion(db: Database, owner: Owner, id: number): void {
	db.transaction(() => {
		getExpansion(db, owner, id);
		db.prepare('DELETE FROM expansions WHERE id = ? AND account_id = ?').run(id, accountOf(owner));
	}).immediate();
}
