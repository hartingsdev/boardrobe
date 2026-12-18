import { api, methodNotAllowed } from '#lib/server/api.js';
import { parseInput } from '#lib/server/domain/errors.js';
import { importGames } from '#lib/server/domain/import.js';
import { importBodySchema } from '#lib/server/operations.js';
import type { RequestHandler } from './$types';

// Auch der Probelauf zählt als Schreiben: Nur-lesen-Schlüssel importieren nicht.
export const POST: RequestHandler = api({ write: true, body: 'required' }, ({ db, accountId, body }) => {
	const { dryRun, rows } = parseInput(importBodySchema, body);
	return importGames(db, accountId, rows as unknown[], dryRun as boolean);
});

export const fallback = methodNotAllowed('POST');
