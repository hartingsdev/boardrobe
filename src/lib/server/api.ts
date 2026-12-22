import { json, type RequestEvent, type RequestHandler } from '@sveltejs/kit';
import { authenticateBearer } from '#lib/server/auth/bearer.js';
import { KeyExpiredError } from '#lib/server/auth/keys.js';
import { ProviderError } from '#lib/server/auth/oidc.js';
import type { Config } from '#lib/server/config.js';
import type { Database } from '#lib/server/db.js';
import { DomainError, type DomainErrorCode } from '#lib/server/domain/errors.js';
import { getRuntime } from '#lib/server/runtime.js';
import type { Owner } from '#lib/server/scope.js';
import type { Problem } from '#lib/texts/problem.js';

// What all routes under `/api/v1` share: checking origin and access, turning away read-only keys,
// reading the JSON body, bringing errors into one format and logging. Access needs a key or an access
// token (`Authorization: Bearer`), never the session cookie of the web interface. There are no CORS
// headers: browsers must not use the API from other sites. Requests with a body need
// `Content-Type: application/json`, otherwise SvelteKit rejects them as a form from another origin before
// the route sees them.

export interface ApiContext<Params extends Record<string, string>> {
	db: Database;
	config: Config;
	owner: Owner;
	params: Params;
	/** The search parameters as described by `ApiOptions.query`, converted but not yet checked by the domain logic. */
	filters: Record<string, string | number | boolean>;
	/** The JSON body; `undefined` if the route reads none or an optional one is missing. */
	body: unknown;
	now: Date;
}

export interface ApiOptions {
	/** The route changes data (a dry run counts too): a read-only key gets 403. */
	write?: boolean;
	/** The search parameters the route knows; all others are `invalid`. Default: none. */
	query?: Readonly<Record<string, QueryKind>>;
	/** The route reads a JSON body; `'required'` insists on one. */
	body?: 'required' | 'optional';
	/** Status of the answer, 200 by default. With 204 there is no content. */
	status?: 200 | 201 | 204;
}

/** An error with everything the answer and the log need. */
class ApiFailure extends Error {
	constructor(
		readonly status: number,
		readonly code: string,
		message: string,
		readonly field?: string,
		readonly headers: Record<string, string> = {},
		/** What goes into the log: the error code, or the name for unexpected errors. */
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
	if (thrown instanceof KeyExpiredError) {
		return new ApiFailure(401, 'unauthorized', thrown.message, undefined, {
			'www-authenticate': 'Bearer error="invalid_token"'
		});
	}
	if (thrown instanceof ProviderError) {
		return new ApiFailure(
			503,
			'unavailable',
			'The sign-in service is unavailable right now. Please try again later.'
		);
	}
	// Messages of unexpected errors can contain names and notes: only the name is logged.
	return new ApiFailure(
		500,
		'internal',
		'Something went wrong. Please try again later.',
		undefined,
		{},
		thrown instanceof Error ? thrown.name : 'Unknown'
	);
}

function failureResponse(failure: ApiFailure): Response {
	const { code, message, field } = failure;
	return json(
		{ error: { code, message, ...(field === undefined ? {} : { field }) } },
		{ status: failure.status, headers: { ...NO_STORE, ...failure.headers } }
	);
}

/** Only method, route pattern (without ids), status and error code or name. */
function log(event: RequestEvent, status: number, detail?: string): void {
	const line = `api ${event.request.method} ${event.route.id ?? '-'} ${status}${detail ? ` ${detail}` : ''}`;
	if (status >= 500) console.error(line);
	else console.info(line);
}

/** The adapter stops reading a body above its size limit (`BODY_SIZE_LIMIT`, 512 KB) with 413. */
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
			'The request is too large. Split it into several smaller requests.'
		);
	}
	if (text.trim() === '') {
		if (mode === 'optional') return undefined;
		throw new ApiFailure(400, 'invalid', 'Send the details as JSON in the body.');
	}
	try {
		return JSON.parse(text);
	} catch {
		throw new ApiFailure(400, 'invalid', 'The body isn’t valid JSON.');
	}
}

/**
 * Turns `run` into the handler of a route. `run` returns the result as a value (it becomes JSON)
 * and throws `DomainError` for errors of the domain logic.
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

			// Browsers name the calling site. Other sites are not supposed to use the API.
			const from = request.headers.get('origin');
			if (from !== null && from !== config.origin.origin) {
				throw new ApiFailure(403, 'cross_origin', 'Requests from this site aren’t allowed.');
			}

			const authorization = request.headers.get('authorization');
			const caller = await authenticateBearer(db, config, authorization);
			if (!caller) {
				throw new ApiFailure(401, 'unauthorized', 'The key or token is missing or invalid.', undefined, {
					'www-authenticate': authorization === null ? 'Bearer' : 'Bearer error="invalid_token"'
				});
			}
			if (options.write && caller.readOnly) {
				throw new ApiFailure(403, 'read_only', 'This key is read-only.');
			}

			const filters = parseQuery(event.url.searchParams, options.query ?? {});
			const body = options.body ? await readBody(request, options.body) : undefined;
			const result = await run({
				db,
				config,
				owner: caller.owner,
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
 * Handler for all methods a route does not know (`fallback`): 405 with `Allow` and in the error format.
 * It needs no access and reveals nothing. The preflight request (`OPTIONS`) of browsers also ends up here
 * and gets no permission.
 */
export function methodNotAllowed(...allowed: string[]): RequestHandler {
	// SvelteKit answers HEAD with the GET handler.
	const allow = allowed.flatMap((method) => (method === 'GET' ? ['GET', 'HEAD'] : [method]));
	return (event) => {
		const failure = new ApiFailure(405, 'method_not_allowed', 'This method isn’t available here.', undefined, {
			allow: allow.join(', ')
		});
		log(event, 405, failure.logged);
		return failureResponse(failure);
	};
}

/** How `parseQuery` reads the values of a search parameter. */
export type QueryKind = 'text' | 'int' | 'bool';

/**
 * The search parameters of a request as a filter object for the domain logic. Unknown and repeated
 * names are `invalid`. Numbers and booleans are converted; whatever does not fit stays text, so that the
 * domain logic rejects it with its own message.
 */
export function parseQuery(
	params: URLSearchParams,
	spec: Readonly<Record<string, QueryKind>>
): Record<string, string | number | boolean> {
	const filters: Record<string, string | number | boolean> = {};
	for (const name of new Set(params.keys())) {
		if (!Object.hasOwn(spec, name)) {
			throw new DomainError('invalid', `Unknown filter: ${name}.`, name);
		}
		const values = params.getAll(name);
		if (values.length > 1) {
			throw new DomainError('invalid', `The filter ${name} may appear only once.`, name);
		}
		const [raw] = values;
		const kind = spec[name];
		if (kind === 'int' && /^\d+$/.test(raw)) filters[name] = Number(raw);
		else if (kind === 'bool' && (raw === 'true' || raw === 'false')) filters[name] = raw === 'true';
		else filters[name] = raw;
	}
	return filters;
}

/** The id from a path. Anything that is not an id cannot exist: `not_found`. */
export function restId(value: string, notFound: Problem): number {
	const id = /^[1-9]\d*$/.test(value) ? Number(value) : NaN;
	if (!Number.isSafeInteger(id)) throw new DomainError('not_found', notFound);
	return id;
}
