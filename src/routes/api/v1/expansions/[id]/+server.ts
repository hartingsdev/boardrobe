import type { ExpansionInput } from '#lib/shared/types.js';
import { api, methodNotAllowed, restId } from '#lib/server/api.js';
import { deleteExpansion, updateExpansion } from '#lib/server/domain/expansions.js';
import { NO_EXPANSION } from '#lib/server/operations.js';
import type { RequestHandler } from './$types';

export const PATCH: RequestHandler = api(
	{ write: true, body: 'required' },
	({ db, accountId, params, body }) =>
		updateExpansion(db, accountId, restId(params.id, NO_EXPANSION), body as Partial<ExpansionInput>)
);

export const DELETE: RequestHandler = api(
	{ write: true, status: 204 },
	({ db, accountId, params }) => deleteExpansion(db, accountId, restId(params.id, NO_EXPANSION))
);

export const fallback = methodNotAllowed('PATCH', 'DELETE');
