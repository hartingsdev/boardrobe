import { api, methodNotAllowed } from '#lib/server/api.js';
import { parseInput } from '#lib/server/domain/errors.js';
import { playedBeforeSchema, setPlayedBefore } from '#lib/server/domain/games.js';
import type { RequestHandler } from './$types';

export const POST: RequestHandler = api({ write: true, body: 'required' }, ({ db, accountId, body }) => {
	const { ids, value } = parseInput(playedBeforeSchema, body);
	return { updated: setPlayedBefore(db, accountId, ids, value) };
});

export const fallback = methodNotAllowed('POST');
