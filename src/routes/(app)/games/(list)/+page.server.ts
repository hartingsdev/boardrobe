import { createLocation } from '#lib/server/domain/locations.js';
import { failed, session } from '#lib/server/pages.js';
import type { Actions } from './$types';

export const actions = {
	/** The first location, created from the empty view. */
	location: async ({ locals, request }) => {
		const { db, accountId } = session(locals);
		const name = String((await request.formData()).get('name') ?? '');
		try {
			createLocation(db, accountId, name);
		} catch (problem) {
			return failed(problem, {});
		}
	}
} satisfies Actions;
