import { redirect } from '@sveltejs/kit';
import { ESTIMABLE, type Estimable } from '#lib/games/types.js';
import { loadBggValues } from '#lib/server/domain/bgg-data.js';
import { archiveGame, deleteGame, getGame, updateGame } from '#lib/server/domain/games.js';
import { listPlays } from '#lib/server/domain/plays.js';
import { gameRank } from '#lib/server/domain/stats.js';
import { failed, gameId, orNotFound, queryWithoutAction, session } from '#lib/server/pages.js';
import type { Actions, PageServerLoad, RequestEvent } from './$types';

export const load: PageServerLoad = ({ locals, params }) => {
	const { db, accountId } = session(locals);
	const id = gameId(params.id);
	return orNotFound(() => {
		const game = getGame(db, accountId, id);
		return {
			game,
			bgg: game.bggId === null ? null : (loadBggValues(db, [game.bggId]).get(game.bggId) ?? null),
			rank: gameRank(db, accountId, id),
			plays: listPlays(db, accountId, { gameId: id, limit: 5 })
		};
	});
};

/** Führt eine Änderung aus; Fehler der Fachlogik kommen als Meldung zurück. */
async function change(
	{ locals, params, request }: RequestEvent,
	run: (db: ReturnType<typeof session>['db'], accountId: number, id: number, form: FormData) => void
) {
	const { db, accountId } = session(locals);
	const id = gameId(params.id);
	const form = await request.formData();
	try {
		run(db, accountId, id, form);
	} catch (problem) {
		return failed(problem, {});
	}
}

export const actions = {
	umziehen: (event) =>
		change(event, (db, accountId, id, form) => {
			updateGame(db, accountId, id, { locationId: Number(form.get('locationId')) });
		}),
	/** „Stimmt so“: nimmt den genannten Feldern die Markierung „geschätzt“. */
	bestaetigen: (event) =>
		change(event, (db, accountId, id, form) => {
			const confirmed = form.getAll('feld');
			const { estimated } = getGame(db, accountId, id);
			const left: Estimable[] = ESTIMABLE.filter(
				(field) => estimated.includes(field) && !confirmed.includes(field)
			);
			updateGame(db, accountId, id, { estimated: left });
		}),
	archivieren: async (event) =>
		(await change(event, (db, accountId, id) => void archiveGame(db, accountId, id))) ??
		redirect(303, `/spiele${queryWithoutAction(event.url)}`),
	loeschen: async (event) =>
		(await change(event, (db, accountId, id) => deleteGame(db, accountId, id))) ??
		redirect(303, `/spiele${queryWithoutAction(event.url)}`)
} satisfies Actions;
