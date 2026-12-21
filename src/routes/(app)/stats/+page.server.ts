import { todayInBerlin } from '#lib/shared/dates.js';
import { statisticsRows } from '#lib/games/statistics-rows.js';
import { setPlayedBefore } from '#lib/server/domain/games.js';
import { statistics } from '#lib/server/domain/stats.js';
import { formAction, session } from '#lib/server/pages.js';
import type { Actions, PageServerLoad } from './$types';

const BATCH = 200;

export const load: PageServerLoad = ({ locals }) => {
	const { db, accountId } = session(locals);
	return statisticsRows(statistics(db, accountId, todayInBerlin(new Date())));
};

export const actions = {
	/** Sets for several games whether they had been played before the app. */
	mark: (event) =>
		formAction(event, ({ db, accountId, form }) => {
			const ids = form.getAll('game').map(Number);
			const played = form.get('played') === 'yes';
			// The domain logic takes at most 200 per call; together it is still all or nothing.
			db.transaction(() => {
				for (let start = 0; start < ids.length; start += BATCH) {
					setPlayedBefore(db, accountId, ids.slice(start, start + BATCH), played);
				}
			}).immediate();
		})
} satisfies Actions;
