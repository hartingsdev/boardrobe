import { api, methodNotAllowed } from '#lib/server/api.js';
import { parseInput } from '#lib/server/domain/errors.js';
import { importGames } from '#lib/server/domain/import.js';
import { importBodySchema } from '#lib/server/operations.js';
import type { RequestHandler } from './$types';

// The dry run counts as writing too: read-only keys do not import.
export const POST: RequestHandler = api({ write: true, body: 'required' }, ({ db, owner, body }) => {
	const { dryRun, rows } = parseInput(importBodySchema, body);
	return importGames(db, owner, rows as unknown[], dryRun as boolean);
});

export const fallback = methodNotAllowed('POST');
