import { api, methodNotAllowed, restId } from '#lib/server/api.js';
import { parseInput } from '#lib/server/domain/errors.js';
import { publicGame, restoreGame } from '#lib/server/domain/games.js';
import { NO_GAME, restoreBodySchema } from '#lib/server/operations.js';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = api(
	{ write: true, body: 'optional' },
	({ db, accountId, params, body }) => {
		const id = restId(params.id, NO_GAME);
		const { locationId } = parseInput(restoreBodySchema, body ?? {});
		return publicGame(restoreGame(db, accountId, id, locationId));
	}
);

export const fallback = methodNotAllowed('POST');
