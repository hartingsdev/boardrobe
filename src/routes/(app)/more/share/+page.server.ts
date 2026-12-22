import { redirect } from '@sveltejs/kit';
import { timeInBerlin, todayInBerlin } from '#lib/shared/dates.js';
import { SHARED_PATH } from '#lib/shared/share-link.js';
import { createLink, deleteLink, isOver, listLinksWithToken, type ShareLink } from '#lib/server/auth/links.js';
import { formAction, session } from '#lib/server/pages.js';
import { getRuntime } from '#lib/server/runtime.js';
import type { Actions, PageServerLoad } from './$types';

/**
 * The time at which a link was made if another one has the same note, or none either, and is from the same day: otherwise
 * nobody could tell them apart. With seconds only if they are from the same minute.
 */
function timeIfNeeded(link: ShareLink, links: ShareLink[]): string | null {
	const made = ({ createdAt }: ShareLink) => {
		const moment = new Date(createdAt);
		return { day: todayInBerlin(moment), time: timeInBerlin(moment) };
	};
	const { day, time } = made(link);
	const alike = links.filter((other) => other.note === link.note).map(made).filter((other) => other.day === day);
	if (alike.length === 1) return null;
	const minute = time.slice(0, 5);
	return alike.filter((other) => other.time.startsWith(minute)).length === 1 ? minute : time;
}

export const load: PageServerLoad = ({ locals }) => {
	const { db, owner } = session(locals);
	const today = todayInBerlin(new Date());
	const { origin } = getRuntime().config;
	const links = listLinksWithToken(db, owner);
	return {
		today,
		links: links.map((link) => {
			const { id, token, note, shownName, createdAt, expiresOn } = link;
			const expired = isOver(expiresOn, today);
			return {
				id,
				/** What to copy, share or open; nothing for a link that no longer works. */
				url: expired ? null : new URL(SHARED_PATH + token, origin).href,
				note,
				shownName,
				created: todayInBerlin(new Date(createdAt)),
				time: timeIfNeeded(link, links),
				expiresOn,
				expired
			};
		})
	};
};

function entered(form: FormData) {
	const text = (name: string) => String(form.get(name) ?? '');
	return { note: text('note'), shownName: text('shownName'), lifetime: text('lifetime') };
}

export const actions = {
	create: async (event) => {
		const result = await formAction(
			event,
			({ db, owner, form }) => ({ id: createLink(db, owner, entered(form), new Date()).id }),
			(form) => ({ values: entered(form) })
		);
		// Without JavaScript: off to the page itself, or loading it again would create another link.
		if ('id' in result && event.request.headers.get('x-sveltekit-action') !== 'true') redirect(303, `/more/share#link-${result.id}`);
		return result;
	},
	delete: (event) => formAction(event, ({ db, owner, id }) => deleteLink(db, owner, id()))
} satisfies Actions;
