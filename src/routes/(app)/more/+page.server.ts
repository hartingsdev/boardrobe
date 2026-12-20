import { CATEGORIES, TAGS, listLabels } from '#lib/server/domain/labels.js';
import { searchGames } from '#lib/server/domain/games.js';
import { listLocations } from '#lib/server/domain/locations.js';
import { listPlayers } from '#lib/server/domain/players.js';
import { session } from '#lib/server/pages.js';
import { APP_VERSION } from '#lib/server/version.js';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals }) => {
	const { db, accountId } = session(locals);
	return {
		locations: listLocations(db, accountId).map(({ name }) => name),
		version: APP_VERSION,
		players: listPlayers(db, accountId).map(({ name }) => name),
		categories: listLabels(CATEGORIES, db, accountId).map(({ name }) => name),
		tags: listLabels(TAGS, db, accountId).map(({ name }) => name),
		/** Counted here: a game kept at several locations is in the number of each. */
		shelved: searchGames(db, accountId, {}).length,
		archived: searchGames(db, accountId, { archived: true }).length
	};
};
