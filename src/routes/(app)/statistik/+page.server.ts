import { todayInBerlin } from '#lib/games/dates.js';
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
	/** Setzt für mehrere Spiele, ob sie schon vor der App gespielt wurden. */
	markieren: (event) =>
		formAction(event, ({ db, accountId, form }) => {
			const ids = form.getAll('spiel').map(Number);
			const played = form.get('gespielt') === 'ja';
			// Die Fachlogik nimmt je Aufruf höchstens 200; zusammen gilt trotzdem alles oder nichts.
			db.transaction(() => {
				for (let start = 0; start < ids.length; start += BATCH) {
					setPlayedBefore(db, accountId, ids.slice(start, start + BATCH), played);
				}
			}).immediate();
		})
} satisfies Actions;
