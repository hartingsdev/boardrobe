import { error } from '@sveltejs/kit';
import { openShelf } from '#lib/server/auth/confirm.js';
import { sharedGames } from '#lib/server/domain/shared-games.js';
import { say } from '#lib/server/language.js';
import { getRuntime } from '#lib/server/runtime.js';
import { tokenIn } from '#lib/shared/share-link.js';
import { problem } from '#lib/texts/problem.js';
import type { PageServerLoad } from './$types';

/** No redirect to the address without a slash: it would be sent before `handle` could add its headers. */
export const trailingSlash = 'ignore';

// The page behind a link to a shelf. Everybody with the link gets it, without signing in, so what it returns is public:
// the name chosen for this link and `sharedGames`, nothing else. Whoever is signed in gets the same as everybody else;
// `handle` does not even look for a session here.
//
// The rest parameter catches whatever became of a link on its way, slashes included, so that every link that does not
// work gives one and the same answer. Nothing but the token is read from the address: filtering happens in the browser.
export const load: PageServerLoad = async ({ params, locals }) => {
	const { db, config } = getRuntime();
	const shelf = await openShelf(db, config, tokenIn(params.token), new Date());
	if (!shelf) error(404, say(locals, problem('linkUnavailable')));
	return { name: shelf.shownName, games: sharedGames(db, shelf.reader) };
};
