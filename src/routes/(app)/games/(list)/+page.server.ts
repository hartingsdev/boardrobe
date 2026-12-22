import { createLocation } from '#lib/server/domain/locations.js';
import { failed, session } from '#lib/server/pages.js';
import type { Actions } from './$types';

export const actions = {
	/** The first location, created from the empty view. */
	location: async ({ locals, request }) => {
		const { db, owner } = session(locals);
		const name = String((await request.formData()).get('name') ?? '');
		try {
			createLocation(db, owner, name);
		} catch (problem) {
			return failed(locals, problem, {});
		}
	}
} satisfies Actions;
