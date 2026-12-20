import { listCategories } from '#lib/server/domain/categories.js';
import { searchGames } from '#lib/server/domain/games.js';
import { listLocations } from '#lib/server/domain/locations.js';
import { listPlayers } from '#lib/server/domain/players.js';
import { session } from '#lib/server/pages.js';
import { APP_VERSION } from '#lib/server/version.js';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals }) => {
	const { db, accountId } = session(locals);
	return {
		version: APP_VERSION,
		locations: listLocations(db, accountId).map(({ name, gameCount }) => ({ name, gameCount })),
		players: listPlayers(db, accountId).map(({ name }) => name),
		categories: listCategories(db, accountId).map(({ name }) => name),
		archived: searchGames(db, accountId, { archived: true }).length
	};
};
