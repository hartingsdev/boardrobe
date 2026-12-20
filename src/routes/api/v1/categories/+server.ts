import { api, methodNotAllowed } from '#lib/server/api.js';
import { CATEGORIES, listLabels } from '#lib/server/domain/labels.js';
import type { RequestHandler } from './$types';

// New ones come about by saving a game that names them; everything else happens in the web interface.
export const GET: RequestHandler = api({}, ({ db, accountId }) => ({
	categories: listLabels(CATEGORIES, db, accountId)
}));

export const fallback = methodNotAllowed('GET');
