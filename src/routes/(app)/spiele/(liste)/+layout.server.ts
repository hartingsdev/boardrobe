import { loadBggValues } from '#lib/server/domain/bgg-data.js';
import { searchGames } from '#lib/server/domain/games.js';
import { listLocations } from '#lib/server/domain/locations.js';
import { session } from '#lib/server/pages.js';
import type { LayoutServerLoad } from './$types';

// Liest mit Absicht nichts aus der Adresse: Gefiltert wird im Browser, ohne neue Anfrage.
export const load: LayoutServerLoad = ({ locals }) => {
	const { db, accountId } = session(locals);
	const games = searchGames(db, accountId, {});
	const bgg = loadBggValues(
		db,
		games.flatMap((game) => game.bggId ?? [])
	);
	return {
		games: games.map((game) => ({
			game,
			bgg: game.bggId === null ? null : (bgg.get(game.bggId) ?? null)
		})),
		locations: listLocations(db, accountId)
	};
};
