import { json } from '@sveltejs/kit';
import { getRuntime } from '#lib/server/runtime.js';
import type { RequestHandler } from './$types';

export const GET: RequestHandler = () => {
	try {
		getRuntime().db.prepare('SELECT 1').get();
		return json({ ok: true });
	} catch (error) {
		console.error('healthz fehlgeschlagen:', (error as Error).message);
		return json({ ok: false }, { status: 503 });
	}
};
