import { error } from '@sveltejs/kit';
import { todayInBerlin } from '#lib/shared/dates.js';
import { SHARED_PATH } from '#lib/shared/share-link.js';
import { createLink, deleteLink, isOver, listLinks } from '#lib/server/auth/links.js';
import { say } from '#lib/server/language.js';
import { formAction, session } from '#lib/server/pages.js';
import { getRuntime } from '#lib/server/runtime.js';
import { problem } from '#lib/texts/problem.js';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals }) => {
	const { db, owner } = session(locals);
	const today = todayInBerlin(new Date());
	return {
		today,
		links: listLinks(db, owner).map(({ id, note, shownName, createdAt, expiresOn }) => ({
			id,
			note,
			shownName,
			created: todayInBerlin(new Date(createdAt)),
			expiresOn,
			expired: isOver(expiresOn, today)
		}))
	};
};

// The address of a new link is only in the one answer to `create`; what is stored is a hash.
export const actions = {
	create: (event) => {
		// As with keys: a form sent in the ordinary way would get a new page that does not show the link but carries it in
		// its source.
		if (event.request.headers.get('x-sveltekit-action') !== 'true') error(400, say(event.locals, problem('reloadFirst')));
		return formAction(event, ({ db, owner, form }) => {
			const text = (name: string) => String(form.get(name) ?? '');
			const input = { note: text('note'), shownName: text('shownName'), lifetime: text('lifetime') };
			const { token } = createLink(db, owner, input, new Date());
			return { url: new URL(SHARED_PATH + token, getRuntime().config.origin).href };
		});
	},
	delete: (event) => formAction(event, ({ db, owner, id }) => deleteLink(db, owner, id()))
} satisfies Actions;
