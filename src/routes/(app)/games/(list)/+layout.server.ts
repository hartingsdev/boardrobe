import { searchGames } from '#lib/server/domain/games.js';
import { listLocations } from '#lib/server/domain/locations.js';
import { lastPlayed } from '#lib/server/domain/stats.js';
import { session } from '#lib/server/pages.js';
import type { LayoutServerLoad } from './$types';

// Deliberately reads nothing from the address: filtering happens in the browser, without a new request.
export const load: LayoutServerLoad = ({ locals }) => {
	const { db, accountId } = session(locals);
	return {
		games: searchGames(db, accountId, {}),
		locations: listLocations(db, accountId),
		/** For “What shall we play?”. */
		lastPlayed: lastPlayed(db, accountId)
	};
};
