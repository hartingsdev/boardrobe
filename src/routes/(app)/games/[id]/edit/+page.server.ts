import { redirect } from '@sveltejs/kit';
import { formValues, inputFromForm, keptEstimates, onTopOf, submittedValues } from '#lib/games/form.js';
import { CATEGORIES, TAGS, listLabels } from '#lib/server/domain/labels.js';
import { changeGame, getGame } from '#lib/server/domain/games.js';
import { listLocations } from '#lib/server/domain/locations.js';
import { allPlayers, listPlayers } from '#lib/server/domain/players.js';
import { gameRank } from '#lib/server/domain/stats.js';
import { failed, gameId, orNotFound, queryWithoutAction, session } from '#lib/server/pages.js';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals, params }) => {
	const { db, accountId } = session(locals);
	const game = orNotFound(() => getGame(db, accountId, gameId(params.id)));
	// An archived game cannot be moved, so the form does not ask for it.
	return {
		game,
		/** With plays it can only be archived, without them deleted. */
		hasPlays: gameRank(db, accountId, game.id) !== null,
		locations: game.archivedAt ? [] : listLocations(db, accountId),
		categories: listLabels(CATEGORIES, db, accountId).map(({ name }) => name),
		tags: listLabels(TAGS, db, accountId).map(({ name }) => name),
		players: listPlayers(db, accountId),
		/** Also those who were taken off the list: they can still explain the game. */
		everybody: allPlayers(db, accountId)
	};
};

export const actions = {
	default: async ({ locals, params, request, url }) => {
		const { db, accountId } = session(locals);
		const id = gameId(params.id);
		const data = await request.formData();
		try {
			changeGame(db, accountId, id, (game) => {
				const input = inputFromForm(onTopOf(formValues(game, allPlayers(db, accountId)), data));
				return { ...input, estimated: keptEstimates(game, input) };
			});
		} catch (problem) {
			const before = data.get('before');
			return failed(problem, {
				values: submittedValues(data),
				before: typeof before === 'string' ? before : undefined
			});
		}
		redirect(303, `/games/${id}${queryWithoutAction(url)}`);
	}
} satisfies Actions;
