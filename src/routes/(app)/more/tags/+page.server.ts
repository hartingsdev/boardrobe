import { TAGS, listLabels } from '#lib/server/domain/labels.js';
import { labelActions } from '#lib/server/label-actions.js';
import { session } from '#lib/server/pages.js';
import type { Actions, PageServerLoad } from './$types';

export const load: PageServerLoad = ({ locals }) => {
	const { db, accountId } = session(locals);
	return { items: listLabels(TAGS, db, accountId) };
};

export const actions = labelActions(TAGS) satisfies Actions;
