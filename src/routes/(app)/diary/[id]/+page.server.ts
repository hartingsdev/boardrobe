import { redirect } from '@sveltejs/kit';
import { backTo } from '#lib/games/diary.js';
import { playFromForm } from '#lib/games/play-form.js';
import { restId } from '#lib/server/api.js';
import { getGame } from '#lib/server/domain/games.js';
import { deletePlay, getPlay, updatePlay } from '#lib/server/domain/plays.js';
import { NO_PLAY } from '#lib/server/operations.js';
import { failed, orNotFound, session } from '#lib/server/pages.js';
import { playChoices } from '#lib/server/play-choices.js';
import type { Actions, PageServerLoad } from './$types';

const playId = (value: string) => orNotFound(() => restId(value, NO_PLAY));

export const load: PageServerLoad = ({ locals, params }) => {
	const { db, accountId } = session(locals);
	const play = orNotFound(() => getPlay(db, accountId, playId(params.id)));
	return { play, ...playChoices(db, accountId, getGame(db, accountId, play.game.id), play) };
};

export const actions = {
	save: async ({ locals, params, request, url }) => {
		const { db, accountId } = session(locals);
		const id = playId(params.id);
		// The request id belongs only to logging.
		const { requestId: _, ...patch } = playFromForm(await request.formData());
		try {
			updatePlay(db, accountId, id, patch);
		} catch (problem) {
			return failed(problem, {});
		}
		redirect(303, backTo(url));
	},
	delete: ({ locals, params, url }) => {
		const { db, accountId } = session(locals);
		const id = playId(params.id);
		orNotFound(() => deletePlay(db, accountId, id));
		redirect(303, backTo(url));
	}
} satisfies Actions;
