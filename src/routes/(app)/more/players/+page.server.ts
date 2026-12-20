import { createPlayer, deletePlayer, formerPlayers, listPlayers, renamePlayer, setRegular } from '#lib/server/domain/players.js';
import { formAction, session } from '#lib/server/pages.js';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals }) => {
	const { db, accountId } = session(locals);
	return { players: listPlayers(db, accountId), former: formerPlayers(db, accountId) };
};

export const actions = {
	create: (event) =>
		formAction(event, ({ db, accountId, form }) => {
			createPlayer(db, accountId, String(form.get('name') ?? ''));
		}),
	rename: (event) =>
		formAction(event, ({ db, accountId, form, id }) =>
			renamePlayer(db, accountId, id(), String(form.get('name') ?? ''))
		),
	/** Off the list; plays and games keep the player. */
	retire: (event) => formAction(event, ({ db, accountId, id }) => setRegular(db, accountId, id(), false)),
	restore: (event) => formAction(event, ({ db, accountId, id }) => setRegular(db, accountId, id(), true)),
	delete: (event) => formAction(event, ({ db, accountId, id }) => deletePlayer(db, accountId, id()))
} satisfies Actions;
