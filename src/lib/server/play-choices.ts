import { todayInBerlin } from '#lib/games/dates.js';
import { posterOf } from '#lib/games/poster.js';
import type { Game } from '#lib/games/types.js';
import type { Database } from '#lib/server/db.js';
import { searchGames } from '#lib/server/domain/games.js';
import { listLocations } from '#lib/server/domain/locations.js';
import { playersByLastPlay } from '#lib/server/domain/players.js';

/**
 * Was im Formular einer Partie zur Wahl steht: die Spiele im Regal und `current`, das auch im Archiv
 * sein darf, dazu Standorte, Mitspieler und der heutige Tag.
 */
export function playChoices(db: Database, accountId: number, current?: Game) {
	const shelf = searchGames(db, accountId, {});
	const games = current && !shelf.some(({ id }) => id === current.id) ? [current, ...shelf] : shelf;
	return {
		games: games.map((game) => ({ ...posterOf(game), locationId: game.locationId })),
		locations: listLocations(db, accountId).map(({ id, name }) => ({ id, name })),
		players: playersByLastPlay(db, accountId),
		today: todayInBerlin(new Date())
	};
}
