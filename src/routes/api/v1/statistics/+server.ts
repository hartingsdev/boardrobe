import { api, methodNotAllowed } from '#lib/server/api.js';
import { publicStatistics, statisticsToday } from '#lib/server/operations.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = api({}, ({ db, accountId, now }) => {
	const { today, ...statistics } = statisticsToday(db, accountId, now);
	return { today, ...publicStatistics(statistics) };
});

export const fallback = methodNotAllowed('GET');
