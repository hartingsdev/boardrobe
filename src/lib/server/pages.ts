// What the pages under `(app)` share: account, ids from the path and errors of the domain logic.
import { error, fail } from '@sveltejs/kit';
import { restId } from '#lib/server/api.js';
import type { Database } from '#lib/server/db.js';
import { DomainError } from '#lib/server/domain/errors.js';
import { NO_GAME } from '#lib/server/operations.js';
import { say } from '#lib/server/language.js';
import { getRuntime } from '#lib/server/runtime.js';
import type { Owner } from '#lib/server/scope.js';
import { problem as about } from '#lib/texts/problem.js';

/** Database and account of the request. `handle` lets only signed-in people reach pages under `(app)`. */
export function session(locals: App.Locals): { db: Database; owner: Owner } {
	if (locals.owner === null) error(401, say(locals, about('signInFirst')));
	return { db: getRuntime().db, owner: locals.owner };
}

/** Runs `run`; whatever does not exist in the account becomes the 404 error page. */
export function orNotFound<T>(locals: App.Locals, run: () => T): T {
	try {
		return run();
	} catch (problem) {
		if (problem instanceof DomainError && problem.code === 'not_found' && !problem.field) {
			error(404, say(locals, problem));
		}
		throw problem;
	}
}

/** The id of a game from the path. */
export const gameId = (locals: App.Locals, value: string): number => orNotFound(locals, () => restId(value, NO_GAME));

/**
 * Answer of a form action to an error of the domain logic: message in the language of the request and field, plus
 * `extra`, for example the input, and that language, so that a page in another one notices. A missing record without a field is the page itself and gives 404.
 */
export function failed<T extends Record<string, unknown>>(locals: App.Locals, problem: unknown, extra: T) {
	if (!(problem instanceof DomainError)) throw problem;
	const { code, field } = problem;
	const message = say(locals, problem);
	if (code === 'not_found' && !field) error(404, message);
	// The first message of every field.
	const errors: Record<string, string> = {};
	for (const one of [problem, ...problem.others]) {
		if (one.field !== undefined) errors[one.field] ??= say(locals, one);
	}
	return fail(code === 'conflict' ? 409 : 400, {
		...extra,
		message,
		field: field ?? null,
		errors,
		language: locals.language
	});
}

interface FormContext {
	db: Database;
	owner: Owner;
	form: FormData;
	/** The id from the field `id`; if it is missing or not an id, the result is 404. */
	id: () => number;
}

/**
 * Runs a form action; errors of the domain logic come back as a message (see `failed`), with what `keep` takes from the
 * form: without JavaScript the page is a new one and has to get back what was entered.
 */
export async function formAction<T, K extends Record<string, unknown> = Record<never, never>>(
	{ locals, request }: { locals: App.Locals; request: Request },
	run: (context: FormContext) => T,
	keep?: (form: FormData) => K
) {
	const { db, owner } = session(locals);
	const form = await request.formData();
	try {
		return run({ db, owner, form, id: () => restId(String(form.get('id')), about('gone')) });
	} catch (problem) {
		return failed(locals, problem, { ...keep?.(form) } as K);
	}
}

/** The filters in the address of a form action, without the action's own name (`?/name`). */
export function queryWithoutAction(url: URL): string {
	const params = new URLSearchParams(url.searchParams);
	for (const name of [...params.keys()]) if (name.startsWith('/')) params.delete(name);
	const query = params.toString();
	return query && `?${query}`;
}
