import { session } from '#lib/server/pages.js';
import { accountOf } from '#lib/server/scope.js';
import type { LayoutServerLoad } from './$types';

export const load: LayoutServerLoad = ({ locals, route, params }) => {
	// Both only read so that SvelteKit reloads the account on every change of page: somebody else may have
	// signed in in another tab. The search (filters), by contrast, triggers nothing.
	void [route.id, params.id];
	return { account: accountOf(session(locals).owner) };
};
