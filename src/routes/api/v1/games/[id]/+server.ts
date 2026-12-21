import type { GameInput } from '#lib/shared/types.js';
import { api, methodNotAllowed, restId } from '#lib/server/api.js';
import { getGame, publicGame, updateGame } from '#lib/server/domain/games.js';
import { NO_GAME } from '#lib/server/operations.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = api({}, ({ db, accountId, params }) =>
	publicGame(getGame(db, accountId, restId(params.id, NO_GAME)))
);

export const PATCH: RequestHandler = api(
	{ write: true, body: 'required' },
	({ db, accountId, params, body }) =>
		publicGame(updateGame(db, accountId, restId(params.id, NO_GAME), body as Partial<GameInput>))
);

// Games are deleted for good only in the web interface.
export const fallback = methodNotAllowed('GET', 'PATCH');
