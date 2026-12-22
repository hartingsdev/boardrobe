import { todayInBerlin } from '#lib/shared/dates.js';
import { SHARED_PATH } from '#lib/shared/share-link.js';
import { createLink, deleteLink, isOver, listLinksWithToken } from '#lib/server/auth/links.js';
import { formAction, session } from '#lib/server/pages.js';
import { getRuntime } from '#lib/server/runtime.js';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals }) => {
	const { db, owner } = session(locals);
	const today = todayInBerlin(new Date());
	const { origin } = getRuntime().config;
	return {
		today,
		links: listLinksWithToken(db, owner).map(({ id, token, note, shownName, createdAt, expiresOn }) => {
			const expired = isOver(expiresOn, today);
			return {
				id,
				/** What to copy, share or open; nothing for a link that no longer works. */
				url: expired ? null : new URL(SHARED_PATH + token, origin).href,
				note,
				shownName,
				created: todayInBerlin(new Date(createdAt)),
				expiresOn,
				expired
			};
		})
	};
};

export const actions = {
	create: (event) =>
		formAction(event, ({ db, owner, form }) => {
			const text = (name: string) => String(form.get(name) ?? '');
			const input = { note: text('note'), shownName: text('shownName'), lifetime: text('lifetime') };
			return { id: createLink(db, owner, input, new Date()).id };
		}),
	delete: (event) => formAction(event, ({ db, owner, id }) => deleteLink(db, owner, id()))
} satisfies Actions;
