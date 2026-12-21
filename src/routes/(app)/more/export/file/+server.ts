import { todayInBerlin } from '#lib/shared/dates.js';
import { exportAccount } from '#lib/server/domain/export.js';
import { session } from '#lib/server/pages.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = ({ locals }) => {
	const { db, owner } = session(locals);
	const now = new Date();
	return new Response(JSON.stringify(exportAccount(db, owner, now), null, '\t'), {
		headers: {
			'content-type': 'application/json; charset=utf-8',
			'content-disposition': `attachment; filename="boardrobe-${todayInBerlin(now)}.json"`
		}
	});
};
