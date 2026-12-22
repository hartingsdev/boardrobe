import { api, methodNotAllowed } from '#lib/server/api.js';
import { parseInput } from '#lib/server/domain/errors.js';
import { listLocations } from '#lib/server/domain/locations.js';
import { addLocation, nameBodySchema } from '#lib/server/operations.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = api({}, ({ db, owner }) => ({
	locations: listLocations(db, owner)
}));

export const POST: RequestHandler = api(
	{ write: true, body: 'required', status: 201 },
	({ db, owner, body }) => addLocation(db, owner, parseInput(nameBodySchema, body).name)
);

export const fallback = methodNotAllowed('GET', 'POST');
