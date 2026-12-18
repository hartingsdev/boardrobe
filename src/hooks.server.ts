import { building } from '$app/env';
import type { Handle, ServerInit } from '@sveltejs/kit/hooks';
import { accountForSession, sessionCookieName } from '#lib/server/auth/session.js';
import { getRuntime } from '#lib/server/runtime.js';

/**
 * Läuft einmal beim Start des Servers. Konfiguration und Datenbank (samt Migrationen) werden hier
 * geöffnet, nicht erst bei der ersten Anfrage: Ist etwas fehlerhaft, startet der Server nicht. Der
 * Prozess endet mit Fehlercode, und die Meldung nennt die fehlerhaften Variablen (nie Werte). Beim
 * Bauen gibt es weder Konfiguration noch Datenbank. Im Entwicklungsserver meldet SvelteKit den
 * Fehler bei jeder Anfrage, statt zu beenden.
 */
export const init: ServerInit = async () => {
	if (building) return;
	getRuntime();
};

/**
 * Lädt die Sitzung nach `event.locals.accountId` und schützt alle Seiten unter `(app)`.
 * `/auth`, `/healthz`, `/api`, `/mcp` und `/.well-known` liegen außerhalb von `(app)` und regeln
 * ihren Zugang selbst.
 */
export const handle: Handle = async ({ event, resolve }) => {
	event.locals.accountId = null;
	// Der Produktionsserver startet mit fehlerhafter Konfiguration gar nicht (siehe `init`). Im
	// Entwicklungsserver und bei einer Datenbank, die später ausfällt, kennt niemand eine Sitzung.
	// Seiten unter (app) leiten dann zur Anmeldung, die den Fehler meldet; /healthz meldet ihn
	// selbst (503).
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
