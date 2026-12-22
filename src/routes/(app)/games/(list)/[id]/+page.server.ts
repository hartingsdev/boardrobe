import { redirect } from '@sveltejs/kit';
import { listedPlay } from '#lib/games/format.js';
import { archiveGame, changeLocations, confirmEstimates, deleteGame, getGame } from '#lib/server/domain/games.js';
import { allPlayers } from '#lib/server/domain/players.js';
import { listPlays } from '#lib/server/domain/plays.js';
import { gameRank } from '#lib/server/domain/stats.js';
import { failed, gameId, orNotFound, queryWithoutAction, session } from '#lib/server/pages.js';
import { getRuntime } from '#lib/server/runtime.js';
import type { Owner } from '#lib/server/scope.js';
import type { Actions, PageServerLoad, RequestEvent } from './$types';

export const load: PageServerLoad = ({ locals, params }) => {
	const { db, owner } = session(locals);
	const id = gameId(locals, params.id);
	return orNotFound(locals, () => {
		const game = getGame(db, owner, id);
		return {
			game,
			explainers: allPlayers(db, owner)
				.filter((player) => game.explainerIds.includes(player.id))
				.map(({ name }) => name),
			rank: gameRank(db, owner, id),
			plays: listPlays(db, owner, { gameId: id, limit: 5 }).map((play) => listedPlay(locals.texts, play))
		};
	});
};

/** Carries out a change; errors of the domain logic come back as a message. */
async function change(
	{ locals, params, request }: RequestEvent,
	run: (db: ReturnType<typeof session>['db'], owner: Owner, id: number, form: FormData) => void
) {
	const { db, owner } = session(locals);
	const id = gameId(locals, params.id);
	const form = await request.formData();
	try {
		run(db, owner, id, form);
	} catch (problem) {
		return failed(locals, problem, {});
	}
}

export const actions = {
	move: (event) =>
		change(event, (db, owner, id, form) => {
			// Adds one location or takes one away; the last one cannot go.
			const location = (name: string) => (form.has(name) ? Number(form.get(name)) : undefined);
			changeLocations(db, owner, id, { add: location('add'), remove: location('remove') });
		}),
	/** “Looks right”: removes the “estimated” mark from the given fields. */
	confirm: (event) =>
		change(event, (db, owner, id, form) => {
			confirmEstimates(db, owner, id, form.getAll('field').map(String));
		}),
	archive: async (event) =>
		(await change(event, (db, owner, id) => void archiveGame(db, owner, id))) ??
		redirect(303, `/games${queryWithoutAction(event.url)}`),
	delete: async (event) =>
		(await change(event, (db, owner, id) => deleteGame(db, getRuntime().config, owner, id))) ??
		redirect(303, `/games${queryWithoutAction(event.url)}`)
} satisfies Actions;
