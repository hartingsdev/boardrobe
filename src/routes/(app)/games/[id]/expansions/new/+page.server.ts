import { redirect } from '@sveltejs/kit';
import { expansionFromForm } from '#lib/games/expansion-form.js';
import { createExpansion } from '#lib/server/domain/expansions.js';
import { getGame } from '#lib/server/domain/games.js';
import { failed, gameId, orNotFound, queryWithoutAction, session } from '#lib/server/pages.js';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals, params }) => {
	const { db, owner } = session(locals);
	const { id, title } = orNotFound(() => getGame(db, owner, gameId(params.id)));
	return { game: { id, title } };
};

export const actions = {
	default: async ({ locals, params, request, url }) => {
		const { db, owner } = session(locals);
		const id = gameId(params.id);
		const data = await request.formData();
		try {
			createExpansion(db, owner, id, expansionFromForm(data));
		} catch (problem) {
			return failed(problem, {});
		}
		redirect(303, `/games/${id}${queryWithoutAction(url)}`);
	}
} satisfies Actions;
