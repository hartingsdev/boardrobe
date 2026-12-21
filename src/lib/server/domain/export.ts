import type { Play } from '#lib/shared/types.js';
import type { Database } from '#lib/server/db.js';
import { CATEGORIES, TAGS, listLabels } from '#lib/server/domain/labels.js';
import { publicGame, searchGames, type PublicGame } from '#lib/server/domain/games.js';
import { listLocations } from '#lib/server/domain/locations.js';
import { allPlayers, type KnownPlayer } from '#lib/server/domain/players.js';
import { newestPlays } from '#lib/server/domain/plays.js';
import type { Owner } from '#lib/server/scope.js';

export interface AccountExport {
	/** Changes when the shape or the values of the file change incompatibly. 2: English values for complexity and motif. 3: categories and tags as lists of the account. */
	version: 3;
	exportedAt: string;
	locations: { id: number; name: string; isMain: boolean }[];
	/** Also those who were taken off the list (`regular: false`); guests are only in their play. */
	players: KnownPlayer[];
	/** The whole list, also those no game has. */
	categories: { id: number; name: string }[];
	tags: { id: number; name: string }[];
	/** First those on the shelf, then the archived ones. */
	games: PublicGame[];
	plays: Play[];
}

/**
 * All of the account's own data to take away, including the lists of recommended player counts. Keys,
 * sessions and the identifier at the sign-in service are not included, and of a game’s own picture only the
 * fact that there is one.
 */
export function exportAccount(db: Database, owner: Owner, now: Date = new Date()): AccountExport {
	return db.transaction(
		(): AccountExport => ({
			version: 3,
			exportedAt: now.toISOString(),
			locations: listLocations(db, owner).map(({ id, name, isMain }) => ({ id, name, isMain })),
			players: allPlayers(db, owner),
			categories: listLabels(CATEGORIES, db, owner).map(({ id, name }) => ({ id, name })),
			tags: listLabels(TAGS, db, owner).map(({ id, name }) => ({ id, name })),
			games: [
				...searchGames(db, owner, {}),
				...searchGames(db, owner, { archived: true })
			].map(publicGame),
			plays: newestPlays(db, owner)
		})
	)();
}
