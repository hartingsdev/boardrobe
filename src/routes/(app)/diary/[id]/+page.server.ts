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

const playId = (locals: App.Locals, value: string) => orNotFound(locals, () => restId(value, NO_PLAY));

export const load: PageServerLoad = ({ locals, params }) => {
	const { db, owner } = session(locals);
	const play = orNotFound(locals, () => getPlay(db, owner, playId(locals, params.id)));
	return { play, ...playChoices(db, owner, getGame(db, owner, play.game.id), play) };
};

export const actions = {
	save: async ({ locals, params, request, url }) => {
		const { db, owner } = session(locals);
		const id = playId(locals, params.id);
		// The request id belongs only to logging.
		const { requestId: _, ...patch } = playFromForm(await request.formData());
		try {
			updatePlay(db, owner, id, patch);
		} catch (problem) {
			return failed(locals, problem, {});
		}
		redirect(303, backTo(url));
	},
	delete: ({ locals, params, url }) => {
		const { db, owner } = session(locals);
		const id = playId(locals, params.id);
		orNotFound(locals, () => deletePlay(db, owner, id));
		redirect(303, backTo(url));
	}
} satisfies Actions;
