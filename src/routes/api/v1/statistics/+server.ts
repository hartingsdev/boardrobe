import { api, methodNotAllowed } from '#lib/server/api.js';
import { statisticsToday } from '#lib/server/operations.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = api({}, ({ db, accountId, now }) =>
	statisticsToday(db, accountId, now)
);

export const fallback = methodNotAllowed('GET');
