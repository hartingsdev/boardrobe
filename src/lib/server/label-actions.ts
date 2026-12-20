import { createLabel, deleteLabel, mergeLabel, renameLabel, type Labels } from '#lib/server/domain/labels.js';
import { formAction } from '#lib/server/pages.js';

type Event = Parameters<typeof formAction>[0];

/** The form actions of the pages for categories and tags. */
export const labelActions = (kind: Labels) => ({
	create: (event: Event) =>
		formAction(event, ({ db, accountId, form }) => {
			createLabel(kind, db, accountId, String(form.get('name') ?? ''));
		}),
	rename: (event: Event) =>
		formAction(event, ({ db, accountId, form, id }) =>
			renameLabel(kind, db, accountId, id(), String(form.get('name') ?? ''))
		),
	merge: (event: Event) =>
		formAction(event, ({ db, accountId, form, id }) =>
			mergeLabel(kind, db, accountId, id(), Number(form.get('targetId')))
		),
	delete: (event: Event) =>
		formAction(event, ({ db, accountId, id }) => deleteLabel(kind, db, accountId, id()))
});
