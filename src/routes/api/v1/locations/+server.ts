import { api, methodNotAllowed } from '#lib/server/api.js';
import { parseInput } from '#lib/server/domain/errors.js';
import { listLocations } from '#lib/server/domain/locations.js';
import { addLocation, nameBodySchema } from '#lib/server/operations.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = api({}, ({ db, accountId }) => ({
	locations: listLocations(db, accountId)
}));

export const POST: RequestHandler = api(
	{ write: true, body: 'required', status: 201 },
	({ db, accountId, body }) => addLocation(db, accountId, parseInput(nameBodySchema, body).name)
);

export const fallback = methodNotAllowed('GET', 'POST');
