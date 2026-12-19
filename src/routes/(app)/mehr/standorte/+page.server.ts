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
	const { db, accountId } = session(locals);
	return { locations: listLocations(db, accountId) };
};

export const actions = {
	anlegen: (event) =>
		formAction(event, ({ db, accountId, form }) => {
			createLocation(db, accountId, String(form.get('name') ?? ''));
		}),
	umbenennen: (event) =>
		formAction(event, ({ db, accountId, form, id }) =>
			renameLocation(db, accountId, id(), String(form.get('name') ?? ''))
		),
	hauptstandort: (event) =>
		formAction(event, ({ db, accountId, id }) => setMainLocation(db, accountId, id())),
	loeschen: (event) => formAction(event, ({ db, accountId, id }) => deleteLocation(db, accountId, id()))
} satisfies Actions;
