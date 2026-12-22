import { api, methodNotAllowed, restId } from '#lib/server/api.js';
import { archiveGame, publicGame } from '#lib/server/domain/games.js';
import { NO_GAME } from '#lib/server/operations.js';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = api({ write: true }, ({ db, owner, params }) =>
	publicGame(archiveGame(db, owner, restId(params.id, NO_GAME)))
);

export const fallback = methodNotAllowed('POST');
