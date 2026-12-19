// Das Gemeinsame der Seiten unter `(app)`: Konto, Nummern aus dem Pfad und Fehler der Fachlogik.
import { error, fail } from '@sveltejs/kit';
import { restId } from '#lib/server/api.js';
import type { Database } from '#lib/server/db.js';
import { DomainError } from '#lib/server/domain/errors.js';
import { NO_GAME } from '#lib/server/operations.js';
import { getRuntime } from '#lib/server/runtime.js';

/** Datenbank und Konto der Anfrage. `handle` lässt nur Angemeldete zu Seiten unter `(app)`. */
export function session(locals: App.Locals): { db: Database; accountId: number } {
	if (locals.accountId === null) error(401, 'Bitte melde dich an.');
	return { db: getRuntime().db, accountId: locals.accountId };
}

/** Führt `run` aus; was es im Konto nicht gibt, wird zur Fehlerseite 404. */
export function orNotFound<T>(run: () => T): T {
	try {
		return run();
	} catch (problem) {
		if (problem instanceof DomainError && problem.code === 'not_found' && !problem.field) {
			error(404, problem.message);
		}
		throw problem;
	}
}

/** Die Nummer eines Spiels aus dem Pfad. */
export const gameId = (value: string): number => orNotFound(() => restId(value, NO_GAME));

/**
 * Antwort einer Formularaktion auf einen Fehler der Fachlogik: Meldung und Feld, dazu `extra`, etwa
 * die Eingaben. Ein fehlender Datensatz ohne Feld ist die Seite selbst und ergibt 404.
 */
export function failed<T extends Record<string, unknown>>(problem: unknown, extra: T) {
	if (!(problem instanceof DomainError)) throw problem;
	const { code, message, field } = problem;
	if (code === 'not_found' && !field) error(404, message);
	return fail(code === 'conflict' ? 409 : 400, { ...extra, message, field: field ?? null });
}

/** Die Filter in der Adresse einer Formularaktion, ohne deren eigenen Namen (`?/name`). */
export function queryWithoutAction(url: URL): string {
	const params = new URLSearchParams(url.searchParams);
	for (const name of [...params.keys()]) if (name.startsWith('/')) params.delete(name);
	const query = params.toString();
	return query && `?${query}`;
}
