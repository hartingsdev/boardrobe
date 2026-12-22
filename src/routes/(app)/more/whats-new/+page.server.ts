import { seeNews } from '#lib/server/domain/account.js';
import { session } from '#lib/server/pages.js';
import type { PageServerLoad } from './$types';

/** Opening the page is enough. The link to it must not load it in advance (../+page.svelte). */
export const load: PageServerLoad = ({ locals }) => {
	const { db, owner } = session(locals);
	seeNews(db, owner);
};
