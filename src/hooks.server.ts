import type { Handle } from '@sveltejs/kit/hooks';
import { accountForSession, SESSION_COOKIE } from '#lib/server/auth/session.js';
import { getRuntime } from '#lib/server/runtime.js';

/**
 * Lädt die Sitzung nach `event.locals.accountId` und schützt alle Seiten unter `(app)`.
 * `/auth`, `/healthz`, `/api`, `/mcp` und `/.well-known` liegen außerhalb von `(app)` und regeln
 * ihren Zugang selbst.
 */
export const handle: Handle = async ({ event, resolve }) => {
	const token = event.cookies.get(SESSION_COOKIE);
	event.locals.accountId = token ? accountForSession(getRuntime().db, token, new Date()) : null;

	if (event.route.id?.startsWith('/(app)') && event.locals.accountId === null) {
		// Nur Lesezugriffe können nach der Anmeldung wiederholt werden.
		const readOnly = event.request.method === 'GET' || event.request.method === 'HEAD';
		const next = readOnly
			? `?next=${encodeURIComponent(event.url.pathname + event.url.search)}`
			: '';
		return new Response(null, { status: 303, headers: { location: `/auth/login${next}` } });
	}
	return resolve(event);
};
