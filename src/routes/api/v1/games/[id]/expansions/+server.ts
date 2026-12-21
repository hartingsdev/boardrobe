import type { ExpansionInput } from '#lib/shared/types.js';
import { api, methodNotAllowed, restId } from '#lib/server/api.js';
import { createExpansion } from '#lib/server/domain/expansions.js';
import { NO_GAME } from '#lib/server/operations.js';
import type { RequestHandler } from './$types';

// The expansions of a game come with the game itself (`GET /games/:id`).
export const POST: RequestHandler = api(
	{ write: true, body: 'required', status: 201 },
	({ db, accountId, params, body }) =>
		createExpansion(db, accountId, restId(params.id, NO_GAME), body as ExpansionInput)
);

export const fallback = methodNotAllowed('POST');
