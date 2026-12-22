import { api, methodNotAllowed, restId } from '#lib/server/api.js';
import { deletePlay, updatePlay, type PlayPatch } from '#lib/server/domain/plays.js';
import { NO_PLAY } from '#lib/server/operations.js';
import type { RequestHandler } from './$types';

export const PATCH: RequestHandler = api(
	{ write: true, body: 'required' },
	({ db, owner, params, body, now }) =>
		updatePlay(db, owner, restId(params.id, NO_PLAY), body as PlayPatch, now)
);

export const DELETE: RequestHandler = api(
	{ write: true, status: 204 },
	({ db, owner, params }) => deletePlay(db, owner, restId(params.id, NO_PLAY))
);

export const fallback = methodNotAllowed('PATCH', 'DELETE');
