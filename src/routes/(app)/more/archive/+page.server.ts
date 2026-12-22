import { todayInBerlin } from '#lib/shared/dates.js';
import { posterOf } from '#lib/shared/poster-source.js';
import { deleteGame, restoreGame, searchGames } from '#lib/server/domain/games.js';
import { listLocations } from '#lib/server/domain/locations.js';
import { statistics } from '#lib/server/domain/stats.js';
import { formAction, session } from '#lib/server/pages.js';
import { getRuntime } from '#lib/server/runtime.js';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals }) => {
	const { db, owner } = session(locals);
	const locations = listLocations(db, owner).map(({ id, name }) => ({ id, name }));
	const { mostPlayed } = statistics(db, owner, todayInBerlin(new Date()));
	const counts = new Map(mostPlayed.map(({ game, count }) => [game.id, count]));
	return {
		locations,
		games: searchGames(db, owner, { archived: true }).map((game) => ({
			...posterOf(game),
			plays: counts.get(game.id) ?? 0,
			location:
				locations
					.filter((location) => game.locationIds.includes(location.id))
					.map(({ name }) => name)
					.join(', ') || null
		}))
	};
};

export const actions = {
	restore: (event) =>
		formAction(event, ({ db, owner, form, id }) => {
			const place = form.get('locationId');
			restoreGame(db, owner, id(), place ? Number(place) : undefined);
		}),
	delete: (event) =>
		formAction(event, ({ db, owner, id }) => deleteGame(db, getRuntime().config, owner, id()))
} satisfies Actions;
