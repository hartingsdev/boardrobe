import { redirect } from '@sveltejs/kit';
import { listedPlay } from '#lib/games/format.js';
import { ESTIMABLE, type Estimable } from '#lib/games/types.js';
import { archiveGame, deleteGame, getGame, updateGame } from '#lib/server/domain/games.js';
import { allPlayers } from '#lib/server/domain/players.js';
import { listPlays } from '#lib/server/domain/plays.js';
import { gameRank } from '#lib/server/domain/stats.js';
import { failed, gameId, orNotFound, queryWithoutAction, session } from '#lib/server/pages.js';
import { getRuntime } from '#lib/server/runtime.js';
import type { Actions, PageServerLoad, RequestEvent } from './$types';

export const load: PageServerLoad = ({ locals, params }) => {
	const { db, accountId } = session(locals);
	const id = gameId(params.id);
	return orNotFound(() => {
		const game = getGame(db, accountId, id);
		return {
			game,
			explainers: allPlayers(db, accountId)
				.filter((player) => game.explainerIds.includes(player.id))
				.map(({ name }) => name),
			rank: gameRank(db, accountId, id),
			plays: listPlays(db, accountId, { gameId: id, limit: 5 }).map(listedPlay)
		};
	});
};

/** Carries out a change; errors of the domain logic come back as a message. */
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
	move: (event) =>
		change(event, (db, accountId, id, form) => {
			// Adds one location or takes one away; the last one cannot go.
			const { locationIds } = getGame(db, accountId, id);
			const [added, removed] = [form.get('add'), form.get('remove')];
			const left = locationIds.filter((location) => removed === null || location !== Number(removed));
			updateGame(db, accountId, id, { locationIds: added === null ? left : [...left, Number(added)] });
		}),
	/** “Looks right”: removes the “estimated” mark from the given fields. */
	confirm: (event) =>
		change(event, (db, accountId, id, form) => {
			const confirmed = form.getAll('field');
			const { estimated } = getGame(db, accountId, id);
			const left: Estimable[] = ESTIMABLE.filter(
				(field) => estimated.includes(field) && !confirmed.includes(field)
			);
			updateGame(db, accountId, id, { estimated: left });
		}),
	archive: async (event) =>
		(await change(event, (db, accountId, id) => void archiveGame(db, accountId, id))) ??
		redirect(303, `/games${queryWithoutAction(event.url)}`),
	delete: async (event) =>
		(await change(event, (db, accountId, id) => deleteGame(db, getRuntime().config, accountId, id))) ??
		redirect(303, `/games${queryWithoutAction(event.url)}`)
} satisfies Actions;
