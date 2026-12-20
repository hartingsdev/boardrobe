import { todayInBerlin } from '#lib/games/dates.js';
import { posterOf } from '#lib/games/poster.js';
import type { Game } from '#lib/games/types.js';
import type { Database } from '#lib/server/db.js';
import { searchGames } from '#lib/server/domain/games.js';
import { listLocations } from '#lib/server/domain/locations.js';
import { playersByLastPlay } from '#lib/server/domain/players.js';
import { otherPlaces } from '#lib/server/domain/plays.js';

/**
 * What the form of a play offers to choose from: the games on the shelf and `current`, which may also be
 * in the archive, plus locations, players and today's date.
 */
export function playChoices(db: Database, accountId: number, current?: Game) {
	const shelf = searchGames(db, accountId, {});
	const games = current && !shelf.some(({ id }) => id === current.id) ? [current, ...shelf] : shelf;
	return {
		games: games.map((game) => ({
			...posterOf(game),
			locationId: game.locationId,
			expansions: game.expansions.map(({ id, name }) => ({ id, name }))
		})),
		locations: listLocations(db, accountId).map(({ id, name }) => ({ id, name })),
		/** Places away from the own locations, to choose again. */
		places: otherPlaces(db, accountId),
		players: playersByLastPlay(db, accountId),
		today: todayInBerlin(new Date())
	};
}
