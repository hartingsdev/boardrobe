import { error, redirect } from '@sveltejs/kit';
import { expansionFromForm } from '#lib/games/expansion-form.js';
import { restId } from '#lib/server/api.js';
import { deleteExpansion, getExpansion, updateExpansion } from '#lib/server/domain/expansions.js';
import { getGame } from '#lib/server/domain/games.js';
import { say } from '#lib/server/language.js';
import { NO_EXPANSION } from '#lib/server/operations.js';
import { failed, gameId, orNotFound, queryWithoutAction, session } from '#lib/server/pages.js';
import type { Actions, PageServerLoad, RequestEvent } from './$types';

/** The expansion from the path; it has to belong to the game in the path. */
function fromPath({ locals, params }: Pick<RequestEvent, 'locals' | 'params'>) {
	const { db, owner } = session(locals);
	const id = gameId(locals, params.id);
	const expansion = orNotFound(locals, () => getExpansion(db, owner, restId(params.expansion, NO_EXPANSION)));
	if (expansion.gameId !== id) error(404, say(locals, NO_EXPANSION));
	return { db, owner, expansion };
}

export const load: PageServerLoad = (event) => {
	const { db, owner, expansion } = fromPath(event);
	const { id, title } = getGame(db, owner, expansion.gameId);
	return { game: { id, title }, expansion };
};

export const actions = {
	save: async (event) => {
		const { db, owner, expansion } = fromPath(event);
		const data = await event.request.formData();
		try {
			updateExpansion(db, owner, expansion.id, expansionFromForm(data));
		} catch (problem) {
			return failed(event.locals, problem, {});
		}
		redirect(303, `/games/${expansion.gameId}${queryWithoutAction(event.url)}`);
	},
	delete: (event) => {
		const { db, owner, expansion } = fromPath(event);
		orNotFound(event.locals, () => deleteExpansion(db, owner, expansion.id));
		redirect(303, `/games/${expansion.gameId}${queryWithoutAction(event.url)}`);
	}
} satisfies Actions;
