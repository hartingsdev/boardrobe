import { session } from '#lib/server/pages.js';
import { accountOf } from '#lib/server/scope.js';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = ({ locals, route, params, url }) => {
	// All three only read so that SvelteKit reloads the account on every change of page: somebody else may have
	// signed in in another tab, or the language has changed. Of the search only the length of the diary
	// counts, because it brings more plays worded by the server; the filters trigger nothing.
	void [route.id, params.id, url.searchParams.get('count')];
	return { account: accountOf(session(locals).owner), language: locals.language };
};
