import { todayInBerlin } from '#lib/shared/dates.js';
import { posterOf } from '#lib/shared/poster-source.js';
import type { Game, Play } from '#lib/shared/types.js';
import type { Database } from '#lib/server/db.js';
import { searchGames } from '#lib/server/domain/games.js';
import { listLocations } from '#lib/server/domain/locations.js';
import { playersByLastPlay } from '#lib/server/domain/players.js';
import { otherPlaces } from '#lib/server/domain/plays.js';

/**
 * What the form of a play offers to choose from: the games on the shelf and `current`, which may also be
 * in the archive, plus locations, players (also those of `play`, the play being changed) and today's date.
 */
export function playChoices(db: Database, accountId: number, current?: Game, play?: Play) {
	const shelf = searchGames(db, accountId, {});
	const games = current && !shelf.some(({ id }) => id === current.id) ? [current, ...shelf] : shelf;
	const regular = playersByLastPlay(db, accountId);
	return {
		games: games.map((game) => ({
			...posterOf(game),
			locationId: game.locationId,
			mode: game.mode,
			expansions: game.expansions.map(({ id, name }) => ({ id, name }))
		})),
		locations: listLocations(db, accountId).map(({ id, name }) => ({ id, name })),
		/** Places away from the own locations, to choose again. */
		places: otherPlaces(db, accountId),
		// Whoever is in the play stays a choice, even if taken off the list since.
		players: [...regular, ...(play?.players ?? []).filter(({ id }) => !regular.some((player) => player.id === id))],
		today: todayInBerlin(new Date())
	};
}
