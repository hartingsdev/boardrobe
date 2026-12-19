import { redirect } from '@sveltejs/kit';
import { backTo } from '#lib/games/diary.js';
import { isStoredAs, playFromForm } from '#lib/games/play-form.js';
import { getGame } from '#lib/server/domain/games.js';
import { createPlay } from '#lib/server/domain/plays.js';
import { failed, gameId, orNotFound, session } from '#lib/server/pages.js';
import { playChoices } from '#lib/server/play-choices.js';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals, url }) => {
	const { db, accountId } = session(locals);
	const wanted = url.searchParams.get('game');
	const game = wanted === null ? undefined : orNotFound(() => getGame(db, accountId, gameId(wanted)));
	const choices = playChoices(db, accountId, game);
	// It does not work without a game; the empty diary explains the way.
	if (choices.games.length === 0) redirect(303, '/diary');
	return { ...choices, gameId: game?.id };
};

export const actions = {
	default: async ({ locals, request, url }) => {
		const { db, accountId } = session(locals);
		const input = playFromForm(await request.formData());
		let play;
		try {
			play = createPlay(db, accountId, input, new Date());
		} catch (problem) {
			return failed(problem, {});
		}
		if (isStoredAs(play, input)) redirect(303, backTo(url));
		// Already saved on the first attempt, the response was lost, and something was changed afterwards.
		const query = new URLSearchParams(url.search);
		query.set('saved', 'differently');
		redirect(303, `/diary/${play.id}?${query}`);
	}
} satisfies Actions;
