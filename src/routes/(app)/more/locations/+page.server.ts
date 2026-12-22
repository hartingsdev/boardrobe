import {
	createLocation,
	deleteLocation,
	listLocations,
	renameLocation,
	setMainLocation
} from '#lib/server/domain/locations.js';
import { formAction, session } from '#lib/server/pages.js';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals }) => {
	const { db, owner } = session(locals);
	return { locations: listLocations(db, owner) };
};

export const actions = {
	create: (event) =>
		formAction(event, ({ db, owner, form }) => {
			createLocation(db, owner, String(form.get('name') ?? ''));
		}),
	rename: (event) =>
		formAction(event, ({ db, owner, form, id }) =>
			renameLocation(db, owner, id(), String(form.get('name') ?? ''))
		),
	main: (event) =>
		formAction(event, ({ db, owner, id }) => setMainLocation(db, owner, id())),
	delete: (event) => formAction(event, ({ db, owner, id }) => deleteLocation(db, owner, id()))
} satisfies Actions;
