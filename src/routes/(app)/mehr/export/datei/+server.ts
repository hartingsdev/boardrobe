import { todayInBerlin } from '#lib/games/dates.js';
import { exportAccount } from '#lib/server/domain/export.js';
import { session } from '#lib/server/pages.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ locals }) => {
	const { db, accountId } = session(locals);
	const now = new Date();
	return new Response(JSON.stringify(exportAccount(db, accountId, now), null, '\t'), {
		headers: {
			'content-type': 'application/json; charset=utf-8',
			'content-disposition': `attachment; filename="brettspiele-${todayInBerlin(now)}.json"`,
			'cache-control': 'no-store'
		}
	});
};
