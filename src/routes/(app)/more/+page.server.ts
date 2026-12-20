import { CATEGORIES, TAGS, listLabels } from '#lib/server/domain/labels.js';
import { searchGames } from '#lib/server/domain/games.js';
import { listLocations } from '#lib/server/domain/locations.js';
import { listPlayers } from '#lib/server/domain/players.js';
import { session } from '#lib/server/pages.js';
import type { PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals }) => {
	const { db, accountId } = session(locals);
	return {
		main: listLocations(db, accountId).find(({ isMain }) => isMain)?.name ?? null,
		players: listPlayers(db, accountId).map(({ name }) => name),
		categories: listLabels(CATEGORIES, db, accountId).length,
		tags: listLabels(TAGS, db, accountId).length,
		archived: searchGames(db, accountId, { archived: true }).length
	};
};
