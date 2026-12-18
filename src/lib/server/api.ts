import { json, type RequestEvent, type RequestHandler } from '@sveltejs/kit';
import { authenticateBearer } from '#lib/server/auth/bearer.js';
import { ProviderError } from '#lib/server/auth/oidc.js';
import type { Config } from '#lib/server/config.js';
import type { Database } from '#lib/server/db.js';
import { DomainError, type DomainErrorCode } from '#lib/server/domain/errors.js';
import { getRuntime } from '#lib/server/runtime.js';

// Das Gemeinsame aller Routen unter `/api/v1`: Herkunft und Zugang prüfen, Nur-lesen-Schlüssel
// abweisen, den JSON-Body lesen, Fehler ins einheitliche Format bringen und protokollieren. Der
// Zugang gilt nur mit Schlüssel oder Zugriffstoken (`Authorization: Bearer`), nie mit dem
// Sitzungscookie der Weboberfläche. CORS-Köpfe gibt es nicht: Browser dürfen die Schnittstelle von
// fremden Seiten aus nicht benutzen. Anfragen mit Body brauchen `Content-Type: application/json`,
// sonst lehnt SvelteKit sie als Formular von fremder Herkunft ab, bevor die Route sie sieht.

export interface ApiContext<Params extends Record<string, string>> {
	db: Database;
	config: Config;
	accountId: number;
	params: Params;
	/** Die Suchparameter nach `ApiOptions.query`, umgewandelt, aber noch nicht von der Fachlogik geprüft. */
	filters: Record<string, string | number | boolean>;
	/** Der JSON-Body; `undefined`, wenn die Route keinen liest oder ein optionaler fehlt. */
	body: unknown;
	now: Date;
}

export interface ApiOptions {
	/** Die Route ändert Daten (auch als Probelauf): ein Nur-lesen-Schlüssel bekommt 403. */
	write?: boolean;
	/** Die Suchparameter, die die Route kennt; alle anderen sind `invalid`. Standard: keine. */
	query?: Readonly<Record<string, QueryKind>>;
	/** Die Route liest einen JSON-Body; `'required'` verlangt ihn. */
	body?: 'required' | 'optional';
	/** Status der Antwort, Standard 200. Bei 204 gibt es keinen Inhalt. */
	status?: 200 | 201 | 204;
}

/** Ein Fehler mit allem, was die Antwort und das Protokoll brauchen. */
class ApiFailure extends Error {
	constructor(
		readonly status: number,
		readonly code: string,
		message: string,
		readonly field?: string,
		readonly headers: Record<string, string> = {},
		/** Was ins Protokoll kommt: der Fehlercode, bei unerwarteten Fehlern ihr Name. */
		readonly logged: string = code
	) {
		super(message);
		this.name = 'ApiFailure';
	}
}

const DOMAIN_STATUS: Record<DomainErrorCode, number> = { invalid: 400, not_found: 404, conflict: 409 };
const NO_STORE = { 'cache-control': 'no-store' };

function toFailure(thrown: unknown): ApiFailure {
	if (thrown instanceof ApiFailure) return thrown;
	if (thrown instanceof DomainError) {
		return new ApiFailure(DOMAIN_STATUS[thrown.code], thrown.code, thrown.message, thrown.field);
	}
	if (thrown instanceof ProviderError) {
		return new ApiFailure(
			503,
			'unavailable',
			'Der Anmeldedienst ist gerade nicht erreichbar. Bitte versuche es später noch einmal.'
		);
	}
	// Meldungen unerwarteter Fehler können Namen und Notizen enthalten: nur der Name wird protokolliert.
	return new ApiFailure(
		500,
		'internal',
		'Etwas ist schiefgegangen. Bitte versuche es später noch einmal.',
		undefined,
		{},
		thrown instanceof Error ? thrown.name : 'Unbekannt'
	);
}

function failureResponse(failure: ApiFailure): Response {
	const { code, message, field } = failure;
	return json(
		{ error: { code, message, ...(field === undefined ? {} : { field }) } },
		{ status: failure.status, headers: { ...NO_STORE, ...failure.headers } }
	);
}

/** Nur Methode, Routenmuster (ohne Nummern), Status und Fehlercode oder -name. */
function log(event: RequestEvent, status: number, detail?: string): void {
	const line = `api ${event.request.method} ${event.route.id ?? '-'} ${status}${detail ? ` ${detail}` : ''}`;
	if (status >= 500) console.error(line);
	else console.info(line);
}

/** Der Adapter bricht das Lesen eines Bodys über seiner Größengrenze (`BODY_SIZE_LIMIT`, 512 KB) mit 413 ab. */
const isTooLarge = (thrown: unknown): boolean =>
	typeof thrown === 'object' && thrown !== null && 'status' in thrown && thrown.status === 413;

async function readBody(request: Request, mode: 'required' | 'optional'): Promise<unknown> {
	let text: string;
	try {
		text = await request.text();
	} catch (thrown) {
		if (!isTooLarge(thrown)) throw thrown;
		throw new ApiFailure(
			413,
			'too_large',
			'Die Anfrage ist zu groß. Teile sie in mehrere kleinere Anfragen auf.'
		);
	}
	if (text.trim() === '') {
		if (mode === 'optional') return undefined;
		throw new ApiFailure(400, 'invalid', 'Sende die Angaben als JSON im Body.');
	}
	try {
		return JSON.parse(text);
	} catch {
		throw new ApiFailure(400, 'invalid', 'Der Body ist kein gültiges JSON.');
	}
}

/**
 * Macht aus `run` den Handler einer Route. `run` liefert das Ergebnis als Wert (er wird zu JSON)
 * und wirft `DomainError` für Fehler der Fachlogik.
 */
export function api<Params extends Record<string, string> = Record<string, string>>(
	options: ApiOptions,
	run: (context: ApiContext<Params>) => unknown
): RequestHandler<Params> {
	return async (event) => {
		let response: Response;
		let detail: string | undefined;
		try {
			const { config, db } = getRuntime();
			const { request } = event;

			// Browser nennen die aufrufende Seite. Fremde Seiten sollen die Schnittstelle nicht benutzen.
			const from = request.headers.get('origin');
			if (from !== null && from !== config.origin.origin) {
				throw new ApiFailure(403, 'cross_origin', 'Anfragen von dieser Seite sind nicht erlaubt.');
			}

			const authorization = request.headers.get('authorization');
			const caller = await authenticateBearer(db, config, authorization);
			if (!caller) {
				throw new ApiFailure(401, 'unauthorized', 'Der Zugang fehlt oder ist ungültig.', undefined, {
					'www-authenticate': authorization === null ? 'Bearer' : 'Bearer error="invalid_token"'
				});
			}
			if (options.write && caller.readOnly) {
				throw new ApiFailure(403, 'read_only', 'Dieser Zugang darf nur lesen.');
			}

			const filters = parseQuery(event.url.searchParams, options.query ?? {});
			const body = options.body ? await readBody(request, options.body) : undefined;
			const result = await run({
				db,
				config,
				accountId: caller.accountId,
				params: event.params,
				filters,
				body,
				now: new Date()
			});
			const status = options.status ?? 200;
			response =
				status === 204
					? new Response(null, { status, headers: NO_STORE })
					: json(result, { status, headers: NO_STORE });
		} catch (thrown) {
			const failure = toFailure(thrown);
			response = failureResponse(failure);
			detail = failure.logged;
		}
		log(event, response.status, detail);
		return response;
	};
}

/**
 * Handler für alle Methoden, die eine Route nicht kennt (`fallback`): 405 mit `Allow` und im
 * Fehlerformat. Er braucht keinen Zugang und verrät nichts. Auch die Vorabfrage (`OPTIONS`) von
 * Browsern landet hier und bekommt keine Erlaubnis.
 */
export function methodNotAllowed(...allowed: string[]): RequestHandler {
	// HEAD beantwortet SvelteKit mit dem GET-Handler.
	const allow = allowed.flatMap((method) => (method === 'GET' ? ['GET', 'HEAD'] : [method]));
	return (event) => {
		const failure = new ApiFailure(405, 'method_not_allowed', 'Diese Methode gibt es hier nicht.', undefined, {
			allow: allow.join(', ')
		});
		log(event, 405, failure.logged);
		return failureResponse(failure);
	};
}

/** Wie `parseQuery` die Werte eines Suchparameters liest. */
export type QueryKind = 'text' | 'int' | 'bool';

/**
 * Die Suchparameter einer Anfrage als Filterobjekt für die Fachlogik. Unbekannte und wiederholte
 * Namen sind `invalid`. Zahlen und Wahrheitswerte werden umgewandelt; was nicht passt, bleibt
 * Text, damit die Fachlogik es mit ihrer eigenen deutschen Meldung ablehnt.
 */
export function parseQuery(
	params: URLSearchParams,
	spec: Readonly<Record<string, QueryKind>>
): Record<string, string | number | boolean> {
	const filters: Record<string, string | number | boolean> = {};
	for (const name of new Set(params.keys())) {
		if (!Object.hasOwn(spec, name)) {
			throw new DomainError('invalid', `Unbekannter Filter: ${name}.`, name);
		}
		const values = params.getAll(name);
		if (values.length > 1) {
			throw new DomainError('invalid', `Der Filter ${name} darf nur einmal vorkommen.`, name);
		}
		const [raw] = values;
		const kind = spec[name];
		if (kind === 'int' && /^\d+$/.test(raw)) filters[name] = Number(raw);
		else if (kind === 'bool' && (raw === 'true' || raw === 'false')) filters[name] = raw === 'true';
		else filters[name] = raw;
	}
	return filters;
}

/** Die Nummer aus einem Pfad. Alles, was keine Nummer ist, kann es nicht geben: `not_found`. */
export function restId(value: string, notFound: string): number {
	const id = /^[1-9]\d*$/.test(value) ? Number(value) : NaN;
	if (!Number.isSafeInteger(id)) throw new DomainError('not_found', notFound);
	return id;
}
