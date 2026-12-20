import { api, methodNotAllowed } from '#lib/server/api.js';
import { listCategories } from '#lib/server/domain/categories.js';
import type { RequestHandler } from './$types';

// New ones come about by saving a game that names them; everything else happens in the web interface.
export const GET: RequestHandler = api({}, ({ db, accountId }) => ({
	categories: listCategories(db, accountId)
}));

export const fallback = methodNotAllowed('GET');
