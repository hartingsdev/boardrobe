import { redirect } from '@sveltejs/kit';
import { inputFromForm, submittedValues } from '#lib/games/form.js';
import { getGame, updateGame } from '#lib/server/domain/games.js';
import { listLocations } from '#lib/server/domain/locations.js';
import { failed, gameId, orNotFound, queryWithoutAction, session } from '#lib/server/pages.js';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals, params }) => {
	const { db, accountId } = session(locals);
	const game = orNotFound(() => getGame(db, accountId, gameId(params.id)));
	// Ein archiviertes Spiel lässt sich nicht umziehen, das Formular fragt dann nicht danach.
	return { game, locations: game.archivedAt ? [] : listLocations(db, accountId) };
};

export const actions = {
	default: async ({ locals, params, request, url }) => {
		const { db, accountId } = session(locals);
		const id = gameId(params.id);
		const data = await request.formData();
		try {
			updateGame(db, accountId, id, inputFromForm(data));
		} catch (problem) {
			return failed(problem, { values: submittedValues(data) });
		}
		redirect(303, `/spiele/${id}${queryWithoutAction(url)}`);
	}
} satisfies Actions;
