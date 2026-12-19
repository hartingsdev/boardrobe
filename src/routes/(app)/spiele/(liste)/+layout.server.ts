import { searchGames } from '#lib/server/domain/games.js';
import { listLocations } from '#lib/server/domain/locations.js';
import { session } from '#lib/server/pages.js';
import type { LayoutServerLoad } from './$types';

// Liest mit Absicht nichts aus der Adresse: Gefiltert wird im Browser, ohne neue Anfrage.
export const load: LayoutServerLoad = ({ locals }) => {
	const { db, accountId } = session(locals);
	return {
		games: searchGames(db, accountId, {}),
		locations: listLocations(db, accountId)
	};
};
