import { redirect } from '@sveltejs/kit';
import { inputFromForm, submittedValues } from '#lib/games/form.js';
import { cutText, TITLE_MAX } from '#lib/shared/types.js';
import { CATEGORIES, TAGS, listLabels } from '#lib/server/domain/labels.js';
import { createGame } from '#lib/server/domain/games.js';
import { listLocations } from '#lib/server/domain/locations.js';
import { listPlayers } from '#lib/server/domain/players.js';
import { failed, session } from '#lib/server/pages.js';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals, url }) => {
	const { db, accountId } = session(locals);
	const locations = listLocations(db, accountId);
	// It does not work without a location; the games view guides you through adding one.
	if (locations.length === 0) redirect(303, '/games');
	// From a search that found nothing (games view). Only a suggestion: saving checks it like any input.
	const title = cutText((url.searchParams.get('title') ?? '').trim(), TITLE_MAX);
	return {
		locations,
		title,
		categories: listLabels(CATEGORIES, db, accountId).map(({ name }) => name),
		tags: listLabels(TAGS, db, accountId).map(({ name }) => name),
		players: listPlayers(db, accountId)
	};
};

export const actions = {
	default: async ({ locals, request }) => {
		const { db, accountId } = session(locals);
		const data = await request.formData();
		let id;
		try {
			id = createGame(db, accountId, inputFromForm(data)).id;
		} catch (problem) {
			return failed(problem, { values: submittedValues(data) });
		}
		redirect(303, `/games/${id}`);
	}
} satisfies Actions;
