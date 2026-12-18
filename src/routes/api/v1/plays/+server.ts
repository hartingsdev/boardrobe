import { api, methodNotAllowed } from '#lib/server/api.js';
import { createPlay, type PlayInput, type PlayQuery } from '#lib/server/domain/plays.js';
import { playsPage } from '#lib/server/operations.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = api(
	{ query: { gameId: 'int', from: 'text', to: 'text', limit: 'int' } },
	({ db, accountId, filters }) => playsPage(db, accountId, filters as PlayQuery)
);

export const POST: RequestHandler = api(
	{ write: true, body: 'required', status: 201 },
	({ db, accountId, body, now }) => createPlay(db, accountId, body as PlayInput, now)
);

export const fallback = methodNotAllowed('GET', 'POST');
