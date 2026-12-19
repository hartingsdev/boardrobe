import { createPlayer, deletePlayer, listPlayers, renamePlayer } from '#lib/server/domain/players.js';
import { formAction, session } from '#lib/server/pages.js';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals }) => {
	const { db, accountId } = session(locals);
	return { players: listPlayers(db, accountId) };
};

export const actions = {
	anlegen: (event) =>
		formAction(event, ({ db, accountId, form }) => {
			createPlayer(db, accountId, String(form.get('name') ?? ''));
		}),
	umbenennen: (event) =>
		formAction(event, ({ db, accountId, form, id }) =>
			renamePlayer(db, accountId, id(), String(form.get('name') ?? ''))
		),
	loeschen: (event) => formAction(event, ({ db, accountId, id }) => deletePlayer(db, accountId, id()))
} satisfies Actions;
