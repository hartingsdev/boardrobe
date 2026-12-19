import { building, dev } from '$app/env';
import type { RequestEvent } from '@sveltejs/kit';
import type { Handle, HandleServerError, ServerInit } from '@sveltejs/kit/hooks';
import { accountForSession, sessionCookieName } from '#lib/server/auth/session.js';
import { startBackups } from '#lib/server/backup-schedule.js';
import { bodyLimitProblem, limitBody } from '#lib/server/body-limit.js';
import { cleanUpImages } from '#lib/server/images.js';
import { getRuntime } from '#lib/server/runtime.js';

/**
 * Die Route, die Bilder liefert und annimmt (src/routes/(app)/spiele/[id]/bild). Sie darf als einzige
 * einen großen Body annehmen und ihre Bilder lange zwischenspeichern lassen.
 */
const IMAGE_ROUTE = '/(app)/spiele/[id]/bild';

/**
 * Läuft einmal beim Start des Servers. Konfiguration und Datenbank (samt Migrationen) werden hier
 * geöffnet, nicht erst bei der ersten Anfrage: Ist etwas fehlerhaft, startet der Server nicht. Der
 * Prozess endet mit Fehlercode, und die Meldung nennt die fehlerhaften Variablen (nie Werte). Beim
 * Bauen gibt es weder Konfiguration noch Datenbank. Der Entwicklungsserver beendet sich nicht: SvelteKit
 * ersetzt dort `handle` durch eine Funktion, die den Fehler wirft. Jede Anfrage, auch `/healthz` und die
 * Anmeldung, antwortet dann mit 500, und die Konsole nennt bei jeder den Grund. Die `handle` unten läuft
 * in diesem Fall gar nicht.
 *
 * Danach beginnt die tägliche Sicherung, und verwaiste Bilder werden entfernt. Der Entwicklungsserver
 * tut beides nicht: Er lädt dieses Modul bei jeder Änderung neu und bekäme dann mehrere Zeitpläne.
 */
export const init: ServerInit = async () => {
	if (building) return;
	const runtime = getRuntime();
	if (dev) return;
	startBackups(runtime);
	cleanUpImages(runtime);
	// Reicht das Limit des Node-Servers nicht für Bilder, bemerkt es sonst erst, wer eines hochlädt.
	const problem = bodyLimitProblem(process.env.BODY_SIZE_LIMIT);
	if (problem) console.error(problem);
};

/**
 * Lädt die Sitzung nach `event.locals.accountId` und schützt alle Seiten unter `(app)`.
 * `/auth`, `/healthz`, `/api`, `/mcp` und `/.well-known` liegen außerhalb von `(app)` und regeln
 * ihren Zugang selbst.
 */
export const handle: Handle = async ({ event, resolve }) => {
	event.locals.accountId = null;
	// Der Node-Server erlaubt für alle Routen bis 11 MB (wegen der Bilder); sonst gelten 512 KB.
	// (`request` ist nur im Typ schreibgeschützt; SvelteKit liest es erst später aus dem Ereignis.)
	if (event.route.id !== IMAGE_ROUTE) (event as { request: Request }).request = limitBody(event.request);
	// Der Produktionsserver startet mit fehlerhafter Konfiguration gar nicht, und der Entwicklungsserver
	// überspringt diese Funktion nach einem Fehler in `init` (siehe dort). Antwortet `getRuntime()` trotzdem
	// einmal nicht, kennt niemand eine Sitzung: Seiten unter (app) leiten zur Anmeldung, die den Fehler
	// meldet, und /healthz meldet ihn selbst (503), statt dass diese Funktion abstürzt.
	const runtime = tryRuntime();
	const token = runtime && event.cookies.get(sessionCookieName(runtime.config));
	if (runtime && token) {
		event.locals.accountId = accountForSession(runtime.db, token, new Date());
	}

	const isPrivate = event.route.id?.startsWith('/(app)') ?? false;
	const response = isPrivate && event.locals.accountId === null ? signedOut(event) : await resolve(event);
	// Seiten und Daten eines Kontos gehören in keinen Zwischenspeicher, auch nicht in den des Browsers.
	// Nur ein Bild (dessen Adresse seine Kennung enthält) darf der Browser behalten, und nur, wenn die
	// Route es selbst so festgelegt hat.
	const keep = event.route.id === IMAGE_ROUTE && response.ok && response.headers.has('cache-control');
	if (isPrivate && !keep) response.headers.set('cache-control', 'private, no-store');
	return response;
};

/** Antwort auf Seiten unter `(app)`, wenn niemand angemeldet ist: zur Anmeldung. */
function signedOut(event: RequestEvent): Response {
	// Nur Lesezugriffe können nach der Anmeldung wiederholt werden.
	const readOnly = event.request.method === 'GET' || event.request.method === 'HEAD';
	// Formulare und Uploads im Hintergrund könnten der Weiterleitung zum Anbieter nicht folgen. Sie
	// bekommen eine Antwort, die der Browser versteht; dort geht es samt Entwurf zur Anmeldung (submit.ts).
	const background =
		event.request.headers.get('x-sveltekit-action') === 'true' ||
		(!readOnly && (event.request.headers.get('accept') ?? '').includes('application/json'));
	if (background) {
		const error = { status: 401, message: 'Bitte melde dich an.' };
		return Response.json({ type: 'error', status: 401, error }, { status: 401 });
	}
	const next = readOnly
		? `?next=${encodeURIComponent(event.url.pathname + event.url.search)}`
		: '';
	return new Response(null, { status: 303, headers: { location: `/auth/login${next}` } });
}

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
