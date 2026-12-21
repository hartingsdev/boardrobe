import { searchGames } from '#lib/server/domain/games.js';
import { listLocations } from '#lib/server/domain/locations.js';
import { lastPlayed } from '#lib/server/domain/stats.js';
import { session } from '#lib/server/pages.js';
import type { LayoutServerLoad } from './$types';

// Deliberately reads nothing from the address: filtering happens in the browser, without a new request.
export const load: LayoutServerLoad = ({ locals }) => {
	const { db, owner } = session(locals);
	return {
		games: searchGames(db, owner, {}),
		locations: listLocations(db, owner),
		/** For “What shall we play?”. */
		lastPlayed: lastPlayed(db, owner)
	};
};
