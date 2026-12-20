import { api, methodNotAllowed } from '#lib/server/api.js';
import { parseInput } from '#lib/server/domain/errors.js';
import { formerPlayers, listPlayers } from '#lib/server/domain/players.js';
import { addPlayer, nameBodySchema } from '#lib/server/operations.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = api({}, ({ db, accountId }) => ({
	players: listPlayers(db, accountId),
	/** Taken off the list, but still in plays or able to explain a game. */
	former: formerPlayers(db, accountId)
}));

export const POST: RequestHandler = api(
	{ write: true, body: 'required', status: 201 },
	({ db, accountId, body }) => addPlayer(db, accountId, parseInput(nameBodySchema, body).name)
);

export const fallback = methodNotAllowed('GET', 'POST');
