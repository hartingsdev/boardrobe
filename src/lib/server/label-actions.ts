import { createLabel, deleteLabel, mergeLabel, renameLabel, type Labels } from '#lib/server/domain/labels.js';
import { formAction } from '#lib/server/pages.js';

type Event = Parameters<typeof formAction>[0];

/** The form actions of the pages for categories and tags. */
export const labelActions = (kind: Labels) => ({
	create: (event: Event) =>
		formAction(event, ({ db, owner, form }) => {
			createLabel(kind, db, owner, String(form.get('name') ?? ''));
		}),
	rename: (event: Event) =>
		formAction(event, ({ db, owner, form, id }) =>
			renameLabel(kind, db, owner, id(), String(form.get('name') ?? ''))
		),
	merge: (event: Event) =>
		formAction(event, ({ db, owner, form, id }) =>
			mergeLabel(kind, db, owner, id(), Number(form.get('targetId')))
		),
	delete: (event: Event) =>
		formAction(event, ({ db, owner, id }) => deleteLabel(kind, db, owner, id()))
});
