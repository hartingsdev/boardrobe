import { redirect } from '@sveltejs/kit';
import { todayInBerlin } from '#lib/shared/dates.js';
import { isOver, listLinks } from '#lib/server/auth/links.js';
import { chooseLanguage, chosenLanguage } from '#lib/server/domain/account.js';
import { CATEGORIES, TAGS, listLabels } from '#lib/server/domain/labels.js';
import { searchGames } from '#lib/server/domain/games.js';
import { listLocations } from '#lib/server/domain/locations.js';
import { listPlayers } from '#lib/server/domain/players.js';
import { formAction, session } from '#lib/server/pages.js';
import { APP_VERSION } from '#lib/server/version.js';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals }) => {
	const { db, owner } = session(locals);
	const today = todayInBerlin(new Date());
	return {
		locations: listLocations(db, owner).map(({ name }) => name),
		/** Empty: no choice, the app follows the browser. */
		chosen: chosenLanguage(db, owner) ?? '',
		version: APP_VERSION,
		players: listPlayers(db, owner).map(({ name }) => name),
		categories: listLabels(CATEGORIES, db, owner).map(({ name }) => name),
		tags: listLabels(TAGS, db, owner).map(({ name }) => name),
		/** Counted here: a game kept at several locations is in the number of each. */
		shelved: searchGames(db, owner, {}).length,
		archived: searchGames(db, owner, { archived: true }).length,
		/** Links to the shelf that work. */
		links: listLinks(db, owner).filter(({ expiresOn }) => !isOver(expiresOn, today)).length
	};
};

export const actions: Actions = {
	language: async (event) => {
		const failure = await formAction(event, ({ db, owner, form }) => chooseLanguage(db, owner, form.get('language') || null));
		if (failure) return failure;
		// Without JavaScript: back to the choice, not to the top of the page.
		redirect(303, '/more#language');
	}
};
