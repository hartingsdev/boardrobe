import { z } from 'zod';
// Relative, because the browser tests load the domain without Vite, where no `#lib` is resolved.
import { problemOf } from '../../shared/schemas.js';
import { englishText, type Problem } from '../../texts/problem.js';

export type DomainErrorCode = 'not_found' | 'invalid' | 'conflict';

/**
 * Error of the domain logic. The message is the English sentence for REST, MCP and the log; it speaks to “you”. The
 * interface shows `problem` in the language of the request instead. `field` names the affected field, if there is one
 * (its name in the code).
 */
export class DomainError extends Error {
	readonly code: DomainErrorCode;
	readonly field?: string;
	/** Missing only for what nobody can cause in the interface, only in REST and MCP: that has just an English message. */
	readonly problem?: Problem;

	constructor(code: DomainErrorCode, problem: Problem | string, field?: string) {
		super(typeof problem === 'string' ? problem : englishText(problem));
		this.name = 'DomainError';
		this.code = code;
		if (typeof problem !== 'string') this.problem = problem;
		if (field !== undefined) this.field = field;
	}
}

/**
 * Checks `value` against the schema and returns the (trimmed) result. The first error becomes an
 * `invalid` error with the problem of the schema (its message if it has none); `field` is the topmost field in the path,
 * for unknown fields the first unknown one, otherwise `rootField`.
 */
export function parseInput<T>(schema: z.ZodType<T>, value: unknown, rootField?: string): T {
	const result = schema.safeParse(value);
	if (result.success) return result.data;
	const issue = result.error.issues[0];
	const first = issue.code === 'unrecognized_keys' ? issue.keys[0] : issue.path[0];
	throw new DomainError('invalid', problemOf(issue) ?? issue.message, first === undefined ? rootField : String(first));
}

/**
 * A strict object schema with readable messages: unknown fields are named, and anything that is not an
 * object gives “The details must be given as an object.”. Only REST and MCP send such objects, so this stays English.
 */
export function strict<T extends z.core.$ZodShape>(shape: T) {
	return z.strictObject(shape, {
		error: (issue) =>
			issue.code === 'unrecognized_keys'
				? `Unknown field: ${issue.keys.join(', ')}.`
				: 'The details must be given as an object.'
	});
}

/**
 * Like `strict`, for the filters of a search: unknown filters are named, and anything that is not an
 * object gives “The search must be given as an object.”. Shared by games and plays; English for the same reason.
 */
export function strictFilters<T extends z.core.$ZodShape>(shape: T) {
	return z.strictObject(shape, {
		error: (issue) =>
			issue.code === 'unrecognized_keys'
				? `Unknown filter: ${issue.keys.join(', ')}.`
				: 'The search must be given as an object.'
	});
}
