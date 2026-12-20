import { error, redirect } from '@sveltejs/kit';
import { expansionFromForm } from '#lib/games/expansion-form.js';
import { restId } from '#lib/server/api.js';
import { deleteExpansion, getExpansion, updateExpansion } from '#lib/server/domain/expansions.js';
import { getGame } from '#lib/server/domain/games.js';
import { NO_EXPANSION } from '#lib/server/operations.js';
import { failed, gameId, orNotFound, queryWithoutAction, session } from '#lib/server/pages.js';
import type { Actions, PageServerLoad, RequestEvent } from './$types';

/** The expansion from the path; it has to belong to the game in the path. */
function fromPath({ locals, params }: Pick<RequestEvent, 'locals' | 'params'>) {
	const { db, accountId } = session(locals);
	const id = gameId(params.id);
	const expansion = orNotFound(() => getExpansion(db, accountId, restId(params.expansion, NO_EXPANSION)));
	if (expansion.gameId !== id) error(404, NO_EXPANSION);
	return { db, accountId, expansion };
}

export const load: PageServerLoad = (event) => {
	const { db, accountId, expansion } = fromPath(event);
	const { id, title } = getGame(db, accountId, expansion.gameId);
	return { game: { id, title }, expansion };
};

export const actions = {
	save: async (event) => {
		const { db, accountId, expansion } = fromPath(event);
		const data = await event.request.formData();
		try {
			updateExpansion(db, accountId, expansion.id, expansionFromForm(data));
		} catch (problem) {
			return failed(problem, {});
		}
		redirect(303, `/games/${expansion.gameId}${queryWithoutAction(event.url)}`);
	},
	delete: (event) => {
		const { db, accountId, expansion } = fromPath(event);
		orNotFound(() => deleteExpansion(db, accountId, expansion.id));
		redirect(303, `/games/${expansion.gameId}${queryWithoutAction(event.url)}`);
	}
} satisfies Actions;
