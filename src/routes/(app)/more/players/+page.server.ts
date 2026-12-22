import { createPlayer, deletePlayer, formerPlayers, listPlayers, renamePlayer, setRegular } from '#lib/server/domain/players.js';
import { formAction, session } from '#lib/server/pages.js';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals }) => {
	const { db, owner } = session(locals);
	return { players: listPlayers(db, owner), former: formerPlayers(db, owner) };
};

export const actions = {
	create: (event) =>
		formAction(event, ({ db, owner, form }) => {
			createPlayer(db, owner, String(form.get('name') ?? ''));
		}),
	rename: (event) =>
		formAction(event, ({ db, owner, form, id }) =>
			renamePlayer(db, owner, id(), String(form.get('name') ?? ''))
		),
	/** Off the list; plays and games keep the player. */
	retire: (event) => formAction(event, ({ db, owner, id }) => setRegular(db, owner, id(), false)),
	restore: (event) => formAction(event, ({ db, owner, id }) => setRegular(db, owner, id(), true)),
	delete: (event) => formAction(event, ({ db, owner, id }) => deletePlayer(db, owner, id()))
} satisfies Actions;
