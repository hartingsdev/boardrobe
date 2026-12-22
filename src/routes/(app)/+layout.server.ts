import { hasNews } from '#lib/server/domain/account.js';
import { session } from '#lib/server/pages.js';
import { accountOf } from '#lib/server/scope.js';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = ({ locals, route, params, url }) => {
	// All three only read so that SvelteKit reloads the account on every change of page: somebody else may have
	// signed in in another tab, or the language has changed. Of the search only the length of the diary
	// counts, because it brings more plays worded by the server; the filters trigger nothing.
	void [route.id, params.id, url.searchParams.get('count')];
	const { db, owner } = session(locals);
	return {
		account: accountOf(owner),
		language: locals.language,
		/** The page itself runs at the same time and marks the notes as seen, so there is nothing to point to there. */
		news: route.id !== '/(app)/more/whats-new' && hasNews(db, owner)
	};
};
