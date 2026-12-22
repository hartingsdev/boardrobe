import { seeNews } from '#lib/server/domain/account.js';
import { session } from '#lib/server/pages.js';
import type { PageServerLoad } from './$types';

/**
 * Opening the page is enough to have seen the notes. They come from here and not from the catalogue in the browser: a tab
 * from before an update only has the old ones, and the new ones would count as seen although nobody saw them.
 */
export const load: PageServerLoad = ({ locals }) => {
	const { db, owner } = session(locals);
	seeNews(db, owner);
	return { notes: locals.texts.whatsNew.notes };
};
