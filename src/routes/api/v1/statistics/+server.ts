import { api, methodNotAllowed } from '#lib/server/api.js';
import { publicStatistics, statisticsToday } from '#lib/server/operations.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = api({}, ({ db, owner, now }) => {
	const { today, ...statistics } = statisticsToday(db, owner, now);
	return { today, ...publicStatistics(statistics) };
});

export const fallback = methodNotAllowed('GET');
