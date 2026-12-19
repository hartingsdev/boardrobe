import { building } from '$app/env';
import type { Handle, HandleServerError, ServerInit } from '@sveltejs/kit/hooks';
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
		// Formulare im Hintergrund könnten der Weiterleitung zum Anbieter nicht folgen. Sie bekommen eine
		// Antwort, die der Browser versteht; dort geht es samt Entwurf zur Anmeldung (submit.ts).
		if (event.request.headers.get('x-sveltekit-action') === 'true') {
			const error = { status: 401, message: 'Bitte melde dich an.' };
			return Response.json({ type: 'error', status: 401, error }, { status: 401 });
		}
		// Nur Lesezugriffe können nach der Anmeldung wiederholt werden.
		const readOnly = event.request.method === 'GET' || event.request.method === 'HEAD';
		const next = readOnly
			? `?next=${encodeURIComponent(event.url.pathname + event.url.search)}`
			: '';
		return new Response(null, { status: 303, headers: { location: `/auth/login${next}` } });
	}
	return resolve(event);
};

/**
 * Deutsche Meldungen für die Fehlerseiten. Eigene Fehler (`error(404, '…')`) bringen ihre schon mit.
 * Unerwartete Fehler werden mit Route, Name und Fundstelle protokolliert, aber ohne ihre Meldung und
 * ohne Adresse, denn darin können Namen und Notizen stehen.
 */
export const handleError: HandleServerError = (problem) => {
	if (problem.kind === 'app') return;
	if (problem.kind !== 'unknown') {
		return {
			message:
				problem.error.status === 404
					? 'Vielleicht wurde sie gelöscht, oder in der Adresse steckt ein Tippfehler.'
					: 'Diese Anfrage versteht die App nicht.'
		};
	}
	const { error, event } = problem;
	const name = error instanceof Error ? error.name : 'Unbekannt';
	const frames = (error instanceof Error ? (error.stack ?? '') : '')
		.split('\n')
		.filter((line) => /^\s+at /.test(line));
	console.error([`seite ${event.request.method} ${event.route.id ?? '-'} 500 ${name}`, ...frames].join('\n'));
	return { message: 'Versuch es in ein paar Minuten noch einmal.' };
};

function tryRuntime() {
	try {
		return getRuntime();
	} catch {
		return null;
	}
}
