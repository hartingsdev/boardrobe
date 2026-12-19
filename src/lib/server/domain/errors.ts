import { z } from 'zod';

export type DomainErrorCode = 'not_found' | 'invalid' | 'conflict';

/**
 * Error of the domain logic. The message speaks to “you” and is meant to be shown; `field` names the
 * affected field, if there is one (its name in the code).
 */
export class DomainError extends Error {
	readonly code: DomainErrorCode;
	readonly field?: string;

	constructor(code: DomainErrorCode, message: string, field?: string) {
		super(message);
		this.name = 'DomainError';
		this.code = code;
		if (field !== undefined) this.field = field;
	}
}

/**
 * Checks `value` against the schema and returns the (trimmed) result. The first error becomes an
 * `invalid` error with the message of the schema; `field` is the topmost field in the path, for unknown
 * fields the first unknown one, otherwise `rootField`.
 */
export function parseInput<T>(schema: z.ZodType<T>, value: unknown, rootField?: string): T {
	const result = schema.safeParse(value);
	if (result.success) return result.data;
	const issue = result.error.issues[0];
	const first = issue.code === 'unrecognized_keys' ? issue.keys[0] : issue.path[0];
	throw new DomainError('invalid', issue.message, first === undefined ? rootField : String(first));
}

/**
 * A strict object schema with readable messages: unknown fields are named, and anything that is not an
 * object gives “The details must be given as an object.”.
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
 * object gives “The search must be given as an object.”. Shared by games and plays.
 */
export function strictFilters<T extends z.core.$ZodShape>(shape: T) {
	return z.strictObject(shape, {
		error: (issue) =>
			issue.code === 'unrecognized_keys'
				? `Unknown filter: ${issue.keys.join(', ')}.`
				: 'The search must be given as an object.'
	});
}
