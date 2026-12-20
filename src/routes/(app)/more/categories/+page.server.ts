import {
	createCategory,
	deleteCategory,
	listCategories,
	mergeCategory,
	renameCategory
} from '#lib/server/domain/categories.js';
import { formAction, session } from '#lib/server/pages.js';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals }) => {
	const { db, accountId } = session(locals);
	return { categories: listCategories(db, accountId) };
};

export const actions = {
	create: (event) =>
		formAction(event, ({ db, accountId, form }) => {
			createCategory(db, accountId, String(form.get('name') ?? ''));
		}),
	rename: (event) =>
		formAction(event, ({ db, accountId, form, id }) =>
			renameCategory(db, accountId, id(), String(form.get('name') ?? ''))
		),
	merge: (event) =>
		formAction(event, ({ db, accountId, form, id }) =>
			mergeCategory(db, accountId, id(), Number(form.get('targetId')))
		),
	delete: (event) => formAction(event, ({ db, accountId, id }) => deleteCategory(db, accountId, id()))
} satisfies Actions;
