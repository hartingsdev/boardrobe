import type { Handle } from '@sveltejs/kit/hooks';
import { accountForSession, sessionCookieName } from '#lib/server/auth/session.js';
import { getRuntime } from '#lib/server/runtime.js';

/**
 * Lädt die Sitzung nach `event.locals.accountId` und schützt alle Seiten unter `(app)`.
 * `/auth`, `/healthz`, `/api`, `/mcp` und `/.well-known` liegen außerhalb von `(app)` und regeln
 * ihren Zugang selbst.
 */
export const handle: Handle = async ({ event, resolve }) => {
	event.locals.accountId = null;
	// Bei fehlerhafter Konfiguration kennt niemand eine Sitzung. Seiten unter (app) leiten dann zur
	// Anmeldung, die den Fehler meldet; /healthz meldet ihn selbst (503).
	const runtime = tryRuntime();
	const token = runtime && event.cookies.get(sessionCookieName(runtime.config));
	if (runtime && token) {
		event.locals.accountId = accountForSession(runtime.db, token, new Date());
	}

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

function tryRuntime() {
	try {
		return getRuntime();
	} catch {
		return null;
	}
}
